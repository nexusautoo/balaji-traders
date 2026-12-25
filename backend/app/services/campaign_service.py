import asyncio
import datetime
from typing import Dict, Any, List, Optional
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.models.models import (
    Campaign, CampaignMedia, Customer, CustomerCategory, CustomerCategoryLink,
    WhatsAppMessage, MessageTemplate, AuditLog, SystemNotification, User, BATCH_DAYS
)
from app.integrations.whatsapp_provider import (
    TemplateValidationError,
    get_whatsapp_provider,
    dispatch_provider_batch,
    is_valid_phone,
    normalize_phone_number,
    sanitize_template_param,
    validate_and_build_template_components,
)
from app.runtime_config import check_whatsapp_readiness, get_effective_whatsapp_config
from app.services.batch_service import compute_customer_validations, get_current_week_key
from app.services.category_customer_service import is_customer_opted_in, _load_categories_for_customers


class DuplicateWeekConfirmationError(Exception):
    def __init__(self, batch_day: str, week_key: str, prior_campaign_name: str):
        self.batch_day = batch_day
        self.week_key = week_key
        self.prior_campaign_name = prior_campaign_name
        super().__init__(
            f"{batch_day.title()} batch already received campaign '{prior_campaign_name}' during week {week_key}. "
            "Confirm to send a new campaign to this batch."
        )


class CampaignReadinessError(Exception):
    def __init__(self, message: str, blockers: List[str]):
        self.blockers = blockers
        super().__init__(message)


class ConcurrentCampaignError(Exception):
    def __init__(self, message: str):
        super().__init__(message)


def recompute_campaign_counts(db: Session, campaign: Campaign) -> Campaign:
    """
    Reconcile campaign counters directly from individual WhatsAppMessage records.
    Never marks a message as delivered unless confirmed by a webhook or delivery state.
    """
    rows = db.query(WhatsAppMessage.status).filter(
        WhatsAppMessage.campaign_id == campaign.id
    ).all()

    total = len(rows)
    submitted = 0
    sent = 0
    delivered = 0
    read = 0
    failed = 0
    pending = 0
    skipped = 0

    for (st,) in rows:
        if st == "SKIPPED":
            skipped += 1
            continue
        if st in ("SUBMITTED", "SENT", "DELIVERED", "READ"):
            submitted += 1
        if st in ("SENT", "DELIVERED", "READ"):
            sent += 1
        if st in ("DELIVERED", "READ"):
            delivered += 1
        if st == "READ":
            read += 1
        if st == "FAILED":
            failed += 1
        if st in ("QUEUED", "SENDING"):
            pending += 1

    active_total = submitted + failed + pending
    campaign.target_count = active_total
    campaign.excluded_count = skipped
    campaign.submitted_count = submitted
    campaign.sent_count = sent
    campaign.delivered_count = delivered
    campaign.read_count = read
    campaign.failed_count = failed
    campaign.pending_count = pending

    if total > 0 and pending == 0 and campaign.status != "CANCELLED":
        if submitted == 0 and failed > 0:
            campaign.status = "FAILED"
        elif failed > 0:
            campaign.status = "PARTIAL"
        else:
            campaign.status = "COMPLETED"
        if not campaign.completed_at:
            campaign.completed_at = datetime.datetime.utcnow()

    return campaign


def serialize_campaign_summary(db: Session, c: Campaign, already_existed: bool = False) -> Dict[str, Any]:
    recompute_campaign_counts(db, c)
    total = c.target_count or 0
    processed = max(0, total - (c.pending_count or 0))
    progress_pct = round((processed / total) * 100.0, 1) if total > 0 else 100.0

    return {
        "id": c.id,
        "name": c.name,
        "batch_day": c.batch_day or "CATEGORY",
        "targeting_mode": c.targeting_mode or ("BATCH" if c.batch_day in BATCH_DAYS else "CATEGORY"),
        "category_ids": c.category_ids or [],
        "category_name": c.category_name,
        "message_text": c.message_text or c.description or "",
        "template_name": c.template_name or (c.template.template_name if c.template else None),
        "media_id": c.media_id,
        "image_filename": c.image_filename,
        "image_preview_url": f"/api/campaigns/media/{c.media_id}" if c.media_id else None,
        "week_key": c.week_key,
        "target_count": total,
        "excluded_count": c.excluded_count or 0,
        "submitted_count": c.submitted_count or 0,
        "sent_count": c.sent_count or 0,
        "delivered_count": c.delivered_count or 0,
        "read_count": c.read_count or 0,
        "failed_count": c.failed_count or 0,
        "pending_count": c.pending_count or 0,
        "progress_percent": progress_pct,
        "status": c.status,
        "already_existed": already_existed,
        "error_summary": c.error_summary,
        "creator_name": c.creator.full_name if c.creator else None,
        "started_at": c.started_at,
        "completed_at": c.completed_at,
        "created_at": c.created_at,
    }


_CAMPAIGN_DISPATCH_LOCKS: Dict[int, asyncio.Lock] = {}


def _get_campaign_lock(campaign_id: int) -> asyncio.Lock:
    lock = _CAMPAIGN_DISPATCH_LOCKS.get(campaign_id)
    if lock is None:
        lock = asyncio.Lock()
        _CAMPAIGN_DISPATCH_LOCKS[campaign_id] = lock
    return lock


class CampaignService:
    @staticmethod
    def preview_campaign_recipients(
        db: Session,
        targeting_mode: str = "CATEGORY",
        category_ids: Optional[List[int]] = None,
        batch_day: Optional[str] = None,
    ) -> Dict[str, Any]:
        mode = (targeting_mode or "CATEGORY").strip().upper()
        if mode not in ("CATEGORY", "ALL_OPTED_IN", "BATCH"):
            raise ValueError("targeting_mode must be CATEGORY, ALL_OPTED_IN, or BATCH.")

        category_names: List[str] = []
        if mode == "CATEGORY":
            clean_cat_ids = sorted({int(cid) for cid in (category_ids or [])})
            if not clean_cat_ids:
                return {
                    "targeting_mode": mode,
                    "category_ids": [],
                    "category_names": [],
                    "total_matched": 0,
                    "eligible_count": 0,
                    "duplicate_count": 0,
                    "opted_out_count": 0,
                    "invalid_count": 0,
                    "recipients": [],
                }
            cats = db.query(CustomerCategory).filter(CustomerCategory.id.in_(clean_cat_ids)).order_by(CustomerCategory.name.asc()).all()
            category_names = [c.name for c in cats]
            matched_cust_ids = {
                r[0]
                for r in db.query(CustomerCategoryLink.customer_id)
                .filter(CustomerCategoryLink.category_id.in_(clean_cat_ids))
                .all()
            }
            candidates = (
                db.query(Customer)
                .filter(Customer.id.in_(matched_cust_ids), Customer.status != "DELETED")
                .order_by(Customer.updated_at.desc(), Customer.id.asc())
                .all()
            ) if matched_cust_ids else []
        elif mode == "BATCH":
            day = (batch_day or "").strip().upper()
            if day not in BATCH_DAYS:
                raise ValueError(f"Invalid batch_day '{batch_day}'.")
            all_cust = db.query(Customer).filter(Customer.status != "DELETED").order_by(Customer.batch_position.asc(), Customer.id.asc()).all()
            candidates = [c for c in all_cust if c.batch_day == day]
            category_names = [f"{day.title()} Batch"]
        else:
            candidates = (
                db.query(Customer)
                .filter(Customer.status != "DELETED")
                .order_by(Customer.updated_at.desc(), Customer.id.asc())
                .all()
            )
            category_names = ["All Opted-In Customers"]

        cat_map = _load_categories_for_customers(db, [c.id for c in candidates])

        seen_phones: Dict[str, Customer] = {}
        recipients = []
        eligible_count = 0
        duplicate_count = 0
        opted_out_count = 0
        invalid_count = 0

        # Sort eligible/opted-in cleanly so valid records take precedence over duplicates
        for cust in candidates:
            norm_phone = normalize_phone_number(cust.mobile or cust.normalized_phone)
            opted_in = is_customer_opted_in(cust)
            phone_valid = is_valid_phone(norm_phone)
            dup_reason = None

            if not opted_in:
                v_status = "OPTED_OUT"
                opted_out_count += 1
            elif not phone_valid:
                v_status = "INVALID_PHONE"
                invalid_count += 1
            elif norm_phone in seen_phones:
                v_status = "DUPLICATE"
                duplicate_count += 1
                dup_of = seen_phones[norm_phone]
                dup_reason = f"Duplicate phone of {dup_of.customer_name} ({norm_phone})"
            else:
                v_status = "VALID"
                seen_phones[norm_phone] = cust
                eligible_count += 1

            recipients.append({
                "id": cust.id,
                "customer_name": cust.customer_name,
                "business_name": cust.business_name,
                "city": cust.city,
                "mobile": cust.mobile,
                "normalized_phone": norm_phone,
                "marketing_opt_in": opted_in,
                "is_phone_valid": phone_valid,
                "is_eligible": v_status == "VALID",
                "validation_status": v_status,
                "duplicate_reason": dup_reason,
                "added_by_balaji": cust.created_by_role == "balaji_owner",
                "created_by_role": cust.created_by_role or "nexus_admin",
                "categories": cat_map.get(cust.id, []),
                "batch_day": cust.batch_day or "UNASSIGNED",
            })

        return {
            "targeting_mode": mode,
            "category_ids": category_ids or [],
            "category_names": category_names,
            "total_matched": len(recipients),
            "eligible_count": eligible_count,
            "duplicate_count": duplicate_count,
            "opted_out_count": opted_out_count,
            "invalid_count": invalid_count,
            "recipients": recipients,
        }

    @staticmethod
    def create_manual_campaign(
        db: Session,
        batch_day: Optional[str] = None,
        message_text: str = "",
        user: User = None,
        media_id: Optional[int] = None,
        campaign_name: Optional[str] = None,
        confirm_duplicate_week: bool = False,
        idempotency_key: Optional[str] = None,
        targeting_mode: Optional[str] = None,
        category_ids: Optional[List[int]] = None,
        selected_customer_ids: Optional[List[int]] = None,
        excluded_customer_ids: Optional[List[int]] = None,
        template_id: Optional[int] = None,
        template_name: Optional[str] = None,
        template_params: Optional[List[str]] = None,
        header_image_url: Optional[str] = None,
    ) -> tuple[Campaign, bool]:
        eff_mode = (targeting_mode or ("CATEGORY" if category_ids else "BATCH")).strip().upper()
        if eff_mode not in ("CATEGORY", "ALL_OPTED_IN", "BATCH"):
            raise ValueError("Invalid targeting_mode. Must be CATEGORY, ALL_OPTED_IN, or BATCH.")

        day: Optional[str] = None
        if eff_mode == "BATCH":
            day = (batch_day or "").strip().upper()
            if day not in BATCH_DAYS:
                raise ValueError(f"Invalid day '{batch_day}'. Select Monday through Saturday.")

        clean_key = (idempotency_key or "").strip()[:64] or None
        if clean_key:
            existing_camp = db.query(Campaign).filter(Campaign.idempotency_key == clean_key).first()
            if existing_camp:
                return existing_camp, True

        # Prevent rapid double-click / concurrent in-flight campaigns for the same target
        active_cutoff = datetime.datetime.utcnow() - datetime.timedelta(minutes=15)
        in_flight_q = db.query(Campaign).filter(
            Campaign.status.in_(["QUEUED", "SENDING"]),
            Campaign.created_at >= active_cutoff,
        )
        if eff_mode == "BATCH":
            in_flight_q = in_flight_q.filter(Campaign.batch_day == day)
        else:
            in_flight_q = in_flight_q.filter(Campaign.targeting_mode == eff_mode)
        in_flight = in_flight_q.first()
        if in_flight and (eff_mode == "BATCH" or (in_flight.category_ids or []) == sorted(category_ids or [])):
            raise ConcurrentCampaignError(
                f"A campaign ('{in_flight.name}') for this audience is already in progress."
            )

        clean_msg = (message_text or "").strip()

        media_obj: Optional[CampaignMedia] = None
        if media_id is not None:
            media_obj = db.query(CampaignMedia).filter(CampaignMedia.id == media_id).first()
            if not media_obj:
                raise ValueError("Uploaded image not found. Please upload JPG, JPEG, or PNG again.")

        cfg = get_effective_whatsapp_config(db)
        selected_tmpl: Optional[MessageTemplate] = None
        if template_id is not None:
            selected_tmpl = db.query(MessageTemplate).filter(MessageTemplate.id == template_id).first()
            if not selected_tmpl:
                raise ValueError("Selected WhatsApp template was not found.")
            selected_template_name = selected_tmpl.template_name
        elif template_name and template_name.strip():
            selected_template_name = template_name.strip()
            selected_tmpl = db.query(MessageTemplate).filter(
                MessageTemplate.template_name == selected_template_name
            ).first()
            if not selected_tmpl:
                raise ValueError(f"WhatsApp template '{selected_template_name}' was not found.")
        else:
            has_img = (media_obj is not None) or bool((header_image_url or "").strip())
            selected_template_name = cfg["image_template_name"] if has_img else cfg["text_template_name"]
            selected_tmpl = db.query(MessageTemplate).filter(
                MessageTemplate.template_name == selected_template_name
            ).first()

        # Require message text unless user provided explicit template_params or a 0/1-var template
        if not clean_msg and template_params is None:
            if selected_tmpl:
                from app.integrations.whatsapp_provider import get_template_requirements
                reqs = get_template_requirements(selected_tmpl)
                if reqs["expected_body_count"] >= 2:
                    raise ValueError("Promotional message cannot be empty.")
            else:
                raise ValueError("Promotional message cannot be empty.")

        # Short-window duplicate blast guard even if idempotency_key was omitted
        short_window = datetime.datetime.utcnow() - datetime.timedelta(seconds=30)
        recent_same_q = db.query(Campaign).filter(
            Campaign.created_by_id == user.id,
            Campaign.targeting_mode == eff_mode,
            Campaign.message_text == clean_msg,
            Campaign.media_id == media_id,
            Campaign.created_at >= short_window,
        )
        if eff_mode == "BATCH":
            recent_same_q = recent_same_q.filter(Campaign.batch_day == day)
        recent_same = recent_same_q.first()
        if recent_same and (eff_mode == "BATCH" or (recent_same.category_ids or []) == sorted(category_ids or [])):
            raise ConcurrentCampaignError(
                "Identical campaign was just submitted seconds ago. Please wait before re-sending."
            )

        # Check API & Template readiness
        has_header_img = (media_obj is not None) or bool((header_image_url or "").strip())
        readiness = check_whatsapp_readiness(
            db,
            has_image=has_header_img,
            template_name=selected_template_name if (template_id is not None or template_name) else None,
        )
        if not readiness["can_send"]:
            raise CampaignReadinessError(
                "; ".join(readiness["blockers"]),
                readiness["blockers"],
            )

        # Strict Meta Error 132000 Pre-Send Template Parameter Validation (FAIL FAST)
        if selected_tmpl:
            try:
                validate_and_build_template_components(
                    template=selected_tmpl,
                    recipient_name="Sample Customer",
                    message_text=clean_msg,
                    explicit_params=template_params,
                    header_media_id="pending_upload" if media_obj is not None else None,
                    header_image_url=header_image_url,
                )
            except TemplateValidationError as tv_err:
                raise ValueError(str(tv_err))

        # Resolve target audience
        week_key = get_current_week_key()
        clean_cat_ids = sorted({int(cid) for cid in (category_ids or [])})
        category_label: Optional[str] = None

        if eff_mode == "BATCH":
            prior_this_week = (
                db.query(Campaign)
                .filter(
                    Campaign.batch_day == day,
                    Campaign.week_key == week_key,
                    Campaign.status != "CANCELLED",
                )
                .order_by(Campaign.created_at.desc())
                .first()
            )
            if prior_this_week and not confirm_duplicate_week:
                raise DuplicateWeekConfirmationError(day, week_key, prior_this_week.name)

            all_customers = (
                db.query(Customer)
                .filter(Customer.status != "DELETED")
                .order_by(Customer.batch_position.asc(), Customer.id.asc())
                .all()
            )
            validations = compute_customer_validations(all_customers)
            recipients = [c for c in all_customers if c.batch_day == day]
            if not recipients:
                raise ValueError(f"No customers found in the {day.title()} batch.")
            category_label = f"{day.title()} Batch"
        elif eff_mode == "CATEGORY":
            if not clean_cat_ids:
                raise ValueError("Select at least one Customer Category before sending.")
            cats = db.query(CustomerCategory).filter(CustomerCategory.id.in_(clean_cat_ids)).order_by(CustomerCategory.name.asc()).all()
            if not cats:
                raise ValueError("Selected customer category does not exist.")
            category_label = ", ".join(c.name for c in cats)[:255]
            matched_cust_ids = {
                r[0]
                for r in db.query(CustomerCategoryLink.customer_id)
                .filter(CustomerCategoryLink.category_id.in_(clean_cat_ids))
                .all()
            }
            recipients = (
                db.query(Customer)
                .filter(Customer.id.in_(matched_cust_ids), Customer.status != "DELETED")
                .order_by(Customer.id.asc())
                .all()
            ) if matched_cust_ids else []
            if not recipients:
                raise ValueError(f"No customers found in category '{category_label}'.")
            validations = None
        else:
            category_label = "All Opted-In Customers"
            recipients = (
                db.query(Customer)
                .filter(Customer.status != "DELETED")
                .order_by(Customer.id.asc())
                .all()
            )
            if not recipients:
                raise ValueError("No customers found in database.")
            validations = None

        selected_set = set(int(x) for x in selected_customer_ids) if selected_customer_ids is not None else None
        excluded_set = set(int(x) for x in excluded_customer_ids) if excluded_customer_ids else set()

        now = datetime.datetime.utcnow()
        default_title = (
            f"{day.title()} Batch Campaign ({now.strftime('%d %b %Y')})"
            if eff_mode == "BATCH"
            else f"{category_label} Campaign ({now.strftime('%d %b %Y')})"
        )
        title = (campaign_name or "").strip() or default_title

        campaign = Campaign(
            name=title,
            description=(clean_msg or title)[:200],
            batch_day=day if eff_mode == "BATCH" else "CATEGORY",
            targeting_mode=eff_mode,
            category_ids=clean_cat_ids if eff_mode == "CATEGORY" else None,
            category_name=category_label,
            template_params={"params": template_params, "header_image_url": header_image_url}
            if (template_params is not None or header_image_url) else None,
            message_text=clean_msg or (selected_tmpl.body_text if selected_tmpl else ""),
            template_id=selected_tmpl.id if selected_tmpl else None,
            template_name=selected_template_name,
            media_id=media_obj.id if media_obj else None,
            image_filename=media_obj.filename if media_obj else None,
            image_mime_type=media_obj.content_type if media_obj else None,
            meta_media_id=media_obj.meta_media_id if media_obj else None,
            week_key=week_key,
            idempotency_key=clean_key,
            audience_type=f"BATCH_{day}" if eff_mode == "BATCH" else eff_mode,
            target_count=len(recipients),
            pending_count=0,
            status="QUEUED",
            created_by_id=user.id,
            approved_by_id=user.id,
            started_at=now,
            worker_heartbeat_at=now,
        )
        db.add(campaign)
        db.flush()

        # Deduplicate recipients by normalized_phone & enforce marketing_opt_in
        seen_customer_ids = set()
        seen_valid_phones = set()
        queued_count = 0

        for cust in recipients:
            if cust.id in seen_customer_ids:
                continue
            seen_customer_ids.add(cust.id)

            if cust.id in excluded_set:
                continue
            if selected_set is not None and cust.id not in selected_set:
                continue

            if validations is not None:
                v = validations.get(cust.id)
                norm_phone = v["normalized_phone"] if v else normalize_phone_number(cust.mobile)
                v_status = v["validation_status"] if v else "VALID"
                dup_reason = v.get("duplicate_reason") if v else None
            else:
                norm_phone = normalize_phone_number(cust.mobile or cust.normalized_phone)
                if not is_customer_opted_in(cust):
                    v_status = "OPTED_OUT"
                elif not is_valid_phone(norm_phone):
                    v_status = "INVALID_PHONE"
                else:
                    v_status = "VALID"
                dup_reason = None

            if selected_tmpl and selected_tmpl.body_text:
                preview_text = selected_tmpl.body_text
                try:
                    built_comps = validate_and_build_template_components(
                        template=selected_tmpl,
                        recipient_name=cust.customer_name,
                        message_text=clean_msg,
                        explicit_params=template_params,
                        header_media_id="pending_upload" if media_obj is not None else None,
                        header_image_url=header_image_url,
                    )
                    bcomp = next((c for c in built_comps if c.get("type") == "body"), None)
                    if bcomp:
                        for pidx, pval in enumerate(bcomp.get("parameters", []), start=1):
                            preview_text = preview_text.replace(f"{{{{{pidx}}}}}", pval.get("text", ""))
                except Exception:
                    preview_text = f"Hello {cust.customer_name},\n\n{clean_msg}\n\nRegards,\nBALAJI TRADERS"
            else:
                preview_text = f"Hello {cust.customer_name},\n\n{clean_msg}\n\nRegards,\nBALAJI TRADERS"

            if v_status == "OPTED_OUT" or not is_customer_opted_in(cust):
                msg_status = "SKIPPED"
                failure_reason = "Excluded: Customer opted out of WhatsApp promotional messages."
            elif v_status == "INVALID_PHONE" or not is_valid_phone(norm_phone):
                msg_status = "SKIPPED"
                failure_reason = f"Excluded: Invalid Indian mobile number ({cust.mobile})."
            elif v_status == "DUPLICATE":
                msg_status = "SKIPPED"
                failure_reason = f"Excluded: {dup_reason or 'Duplicate phone number'}."
            elif norm_phone in seen_valid_phones:
                msg_status = "SKIPPED"
                failure_reason = f"Excluded: Duplicate phone number ({norm_phone}) already queued in this campaign."
            else:
                seen_valid_phones.add(norm_phone)
                msg_status = "QUEUED"
                failure_reason = None
                queued_count += 1

            db.add(WhatsAppMessage(
                customer_id=cust.id,
                customer_name_snapshot=cust.customer_name,
                phone_number=norm_phone or str(cust.mobile or ""),
                message_type="PROMOTION",
                batch_day=day if eff_mode == "BATCH" else cust.batch_day,
                category_name=category_label,
                template_id=selected_tmpl.id if selected_tmpl else None,
                campaign_id=campaign.id,
                content_preview=preview_text,
                status=msg_status,
                failure_reason=failure_reason,
                scheduled_at=now,
                sent_by_user_id=user.id,
            ))

        if queued_count == 0 and eff_mode != "BATCH":
            db.rollback()
            raise ValueError("No eligible opted-in recipients with valid phone numbers were selected to send.")

        db.flush()
        recompute_campaign_counts(db, campaign)

        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="START_MANUAL_CAMPAIGN",
            entity_type="Campaign",
            entity_id=str(campaign.id),
            details={
                "targeting_mode": eff_mode,
                "batch_day": day,
                "category_name": category_label,
                "target_count": campaign.target_count,
                "has_image": bool(media_obj),
                "week_key": week_key,
            },
        ))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            if clean_key:
                existing_camp = db.query(Campaign).filter(Campaign.idempotency_key == clean_key).first()
                if existing_camp:
                    return existing_camp, True
            raise
        db.refresh(campaign)
        return campaign, False

    @staticmethod
    async def process_campaign_dispatch(campaign_id: int, session_factory) -> Dict[str, Any]:
        """
        Execute sending of all QUEUED messages in a campaign in controlled rate-limited batches.
        Serialized per campaign_id via asyncio.Lock so overlapping tasks never double-send.
        """
        lock = _get_campaign_lock(campaign_id)
        async with lock:
            return await CampaignService._run_campaign_dispatch(campaign_id, session_factory)

    @staticmethod
    async def _run_campaign_dispatch(campaign_id: int, session_factory) -> Dict[str, Any]:
        db: Session = session_factory()
        try:
            campaign = db.query(Campaign).filter(Campaign.id == campaign_id).first()
            if not campaign:
                return {"success": False, "message": "Campaign not found"}

            queued_msgs = (
                db.query(WhatsAppMessage)
                .options(joinedload(WhatsAppMessage.customer))
                .filter(
                    WhatsAppMessage.campaign_id == campaign.id,
                    WhatsAppMessage.status == "QUEUED",
                )
                .order_by(WhatsAppMessage.id.asc())
                .all()
            )

            if not queued_msgs:
                recompute_campaign_counts(db, campaign)
                db.commit()
                return {"success": True, "processed": 0}

            campaign.status = "SENDING"
            db.commit()

            provider = get_whatsapp_provider(db)
            cfg = get_effective_whatsapp_config(db)
            if cfg["effective_provider"] == "worker":
                recompute_campaign_counts(db, campaign)
                db.commit()
                return {"success": True, "mode": "worker", "queued": len(queued_msgs)}

            template_name = campaign.template_name or cfg["text_template_name"]
            template_obj = (
                db.query(MessageTemplate).filter(MessageTemplate.id == campaign.template_id).first()
                if campaign.template_id
                else db.query(MessageTemplate).filter(MessageTemplate.template_name == template_name).first()
            )
            template_lang = (template_obj.language if template_obj and template_obj.language else cfg["template_language"]) or "en"
            t_params_cfg = campaign.template_params if isinstance(campaign.template_params, dict) else {}
            explicit_params = t_params_cfg.get("params")
            header_image_url = t_params_cfg.get("header_image_url")

            # Upload image media once per campaign if attached
            if campaign.media_id and not campaign.meta_media_id:
                media_obj = db.query(CampaignMedia).filter(CampaignMedia.id == campaign.media_id).first()
                if media_obj:
                    up_res = await provider.upload_media(
                        file_bytes=media_obj.data,
                        content_type=media_obj.content_type,
                        filename=media_obj.filename,
                    )
                    if not up_res["success"]:
                        err_reason = up_res.get("failure_reason") or "Failed to upload image to Meta Media API"
                        fail_ts = datetime.datetime.utcnow()
                        for m in queued_msgs:
                            m.status = "FAILED"
                            m.failed_at = fail_ts
                            m.failure_reason = err_reason
                            m.api_response_raw = up_res.get("raw_response")
                        campaign.error_summary = err_reason
                        campaign.status = "FAILED"
                        campaign.completed_at = fail_ts
                        recompute_campaign_counts(db, campaign)
                        db.commit()
                        return {"success": False, "message": err_reason}
                    campaign.meta_media_id = up_res["media_id"]
                    media_obj.meta_media_id = up_res["media_id"]
                    db.commit()

            # Controlled parallel chunks of 15 with 200ms pause between chunks
            chunk_size = 15

            for i in range(0, len(queued_msgs), chunk_size):
                chunk = queued_msgs[i:i + chunk_size]
                payloads = []
                now = datetime.datetime.utcnow()

                for msg in chunk:
                    msg.status = "SENDING"
                    msg.sent_at = now
                    cust_name = (
                        (msg.customer.customer_name if msg.customer else None)
                        or msg.customer_name_snapshot
                        or "Customer"
                    )
                    if template_obj:
                        components = validate_and_build_template_components(
                            template=template_obj,
                            recipient_name=cust_name,
                            message_text=campaign.message_text or "",
                            explicit_params=explicit_params,
                            header_media_id=campaign.meta_media_id,
                            header_image_url=header_image_url,
                        )
                    else:
                        components = []
                        if campaign.meta_media_id:
                            components.append({
                                "type": "header",
                                "parameters": [
                                    {"type": "image", "image": {"id": campaign.meta_media_id}}
                                ]
                            })
                        components.append({
                            "type": "body",
                            "parameters": [
                                {"type": "text", "text": sanitize_template_param(cust_name)},
                                {"type": "text", "text": sanitize_template_param(campaign.message_text or "")},
                            ]
                        })
                    payloads.append({
                        "phone": msg.phone_number,
                        "template_name": template_name,
                        "language_code": template_lang,
                        "components": components,
                    })

                db.commit()

                results = await dispatch_provider_batch(provider, payloads, concurrency=15)

                res_ts = datetime.datetime.utcnow()
                for msg, res in zip(chunk, results):
                    msg.api_response_raw = res.get("raw_response")
                    if res["success"]:
                        msg.status = res["status"]  # SUBMITTED (awaiting delivery webhook)
                        msg.whatsapp_message_id = res["message_id"]
                        msg.meta_media_id = campaign.meta_media_id
                        msg.error_code = None
                        msg.failure_reason = None
                    else:
                        msg.status = "FAILED"
                        msg.failed_at = res_ts
                        msg.error_code = res.get("error_code")
                        msg.failure_reason = res.get("failure_reason", "WhatsApp API dispatch error")

                campaign.worker_heartbeat_at = datetime.datetime.utcnow()
                recompute_campaign_counts(db, campaign)
                db.commit()

                # 200ms pause between parallel chunks in live Meta mode; brief yield in mock mode
                if i + chunk_size < len(queued_msgs):
                    if cfg["effective_provider"] == "meta":
                        await asyncio.sleep(0.2)
                    else:
                        await asyncio.sleep(0.01)

            campaign.completed_at = datetime.datetime.utcnow()
            recompute_campaign_counts(db, campaign)
            db.add(SystemNotification(
                recipient_role="ALL",
                title=f"{(campaign.batch_day or '').title()} Campaign Dispatch Finished",
                message=(
                    f"Campaign '{campaign.name}': {campaign.submitted_count} submitted to WhatsApp, "
                    f"{campaign.failed_count} failed out of {campaign.target_count} batch recipients."
                ),
                category="WHATSAPP",
                is_read=False,
            ))
            db.commit()
            return {"success": True, "campaign_id": campaign.id}
        except Exception as e:
            db.rollback()
            camp = db.query(Campaign).filter(Campaign.id == campaign_id).first()
            if camp:
                camp.status = "FAILED"
                camp.error_summary = f"Dispatch interrupted ({type(e).__name__})"
                db.commit()
            return {"success": False, "message": f"Dispatch interrupted ({type(e).__name__})"}
        finally:
            db.close()

    @staticmethod
    def queue_failed_retries(db: Session, campaign_id: int, user: User) -> Dict[str, Any]:
        """
        Re-queue ONLY eligible FAILED recipients in the campaign.
        Never touches SUBMITTED, SENT, DELIVERED, READ, SKIPPED, or TIMEOUT_UNCONFIRMED recipients
        (since Meta may have already accepted a timed-out HTTP request).
        """
        campaign = db.query(Campaign).filter(Campaign.id == campaign_id).first()
        if not campaign:
            raise ValueError("Campaign not found")

        failed_msgs = (
            db.query(WhatsAppMessage)
            .options(joinedload(WhatsAppMessage.customer))
            .filter(
                WhatsAppMessage.campaign_id == campaign_id,
                WhatsAppMessage.status == "FAILED",
            )
            .all()
        )

        eligible_requeued = 0
        ineligible_skipped = 0
        unconfirmed_timeout_skipped = 0

        now = datetime.datetime.utcnow()
        for msg in failed_msgs:
            if msg.error_code == "TIMEOUT_UNCONFIRMED":
                unconfirmed_timeout_skipped += 1
                ineligible_skipped += 1
                continue
            cust = msg.customer
            if not cust or cust.opt_out or not cust.whatsapp_opt_in or not is_valid_phone(msg.phone_number):
                ineligible_skipped += 1
                continue
            msg.status = "QUEUED"
            msg.retry_count = (msg.retry_count or 0) + 1
            msg.last_retry_at = now
            msg.error_code = None
            msg.failure_reason = None
            eligible_requeued += 1

        if eligible_requeued == 0:
            reason = (
                f"Skipped {unconfirmed_timeout_skipped} unconfirmed timeout message(s) because Meta may have already accepted them."
                if unconfirmed_timeout_skipped > 0
                else "No eligible failed messages to retry (invalid phone numbers or opted-out contacts cannot be retried)."
            )
            return {
                "success": False,
                "requeued_count": 0,
                "ineligible_skipped": ineligible_skipped,
                "unconfirmed_timeout_skipped": unconfirmed_timeout_skipped,
                "message": reason,
            }

        campaign.status = "SENDING"
        campaign.completed_at = None
        recompute_campaign_counts(db, campaign)

        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="RETRY_FAILED_CAMPAIGN",
            entity_type="Campaign",
            entity_id=str(campaign.id),
            details={
                "requeued": eligible_requeued,
                "ineligible_skipped": ineligible_skipped,
                "unconfirmed_timeout_skipped": unconfirmed_timeout_skipped,
            },
        ))
        db.commit()

        extra = (
            f" ({unconfirmed_timeout_skipped} unconfirmed timeout row(s) excluded to prevent double sends.)"
            if unconfirmed_timeout_skipped > 0
            else ""
        )
        return {
            "success": True,
            "requeued_count": eligible_requeued,
            "ineligible_skipped": ineligible_skipped,
            "unconfirmed_timeout_skipped": unconfirmed_timeout_skipped,
            "message": f"Retrying {eligible_requeued} eligible failed message(s).{extra}",
        }

    @staticmethod
    def simulate_mock_webhooks(db: Session, campaign_id: int) -> Dict[str, Any]:
        """
        Simulates Meta webhook delivery & read receipts ONLY in MOCK mode so users
        can test the full SUBMITTED -> SENT -> DELIVERED -> READ webhook flow safely.
        """
        cfg = get_effective_whatsapp_config(db)
        if cfg["effective_provider"] != "mock":
            raise ValueError("Webhook simulation is only available in Mock Simulation mode.")

        campaign = db.query(Campaign).filter(Campaign.id == campaign_id).first()
        if not campaign:
            raise ValueError("Campaign not found")

        msgs = db.query(WhatsAppMessage).filter(
            WhatsAppMessage.campaign_id == campaign_id,
            WhatsAppMessage.status.in_(["SUBMITTED", "SENT", "DELIVERED"]),
        ).order_by(WhatsAppMessage.id.asc()).all()

        now = datetime.datetime.utcnow()
        updated_delivered = 0
        updated_read = 0
        simulated_failed = 0

        existing_failures = db.query(WhatsAppMessage).filter(
            WhatsAppMessage.campaign_id == campaign_id,
            WhatsAppMessage.status == "FAILED",
        ).count()
        eligible_for_sim_bounce = (existing_failures == 0 and len(msgs) >= 3)

        for idx, msg in enumerate(msgs):
            if msg.status in ("SUBMITTED", "SENT"):
                # Simulate up to 2 transient delivery bounces on initial sandbox pass so Retry Failed can be tested
                if eligible_for_sim_bounce and msg.retry_count == 0 and simulated_failed < 2 and idx >= len(msgs) - 2:
                    msg.status = "FAILED"
                    msg.error_code = "131047"
                    msg.failure_reason = "Simulated temporary delivery bounce — click Retry Eligible Failed to re-send"
                    simulated_failed += 1
                elif idx % 3 == 0:
                    msg.status = "READ"
                    msg.delivered_at = msg.delivered_at or now
                    msg.read_at = now
                    updated_delivered += 1
                    updated_read += 1
                else:
                    msg.status = "DELIVERED"
                    msg.delivered_at = now
                    updated_delivered += 1
            elif msg.status == "DELIVERED" and idx % 2 == 0:
                msg.status = "READ"
                msg.read_at = now
                updated_read += 1

        recompute_campaign_counts(db, campaign)
        db.commit()

        return {
            "success": True,
            "updated_delivered": updated_delivered,
            "updated_read": updated_read,
            "simulated_failed": simulated_failed,
        }

    @staticmethod
    def recover_interrupted_campaigns(db: Session, session_factory) -> List[int]:
        """
        Resume any interrupted DB-backed campaign dispatch if the host restarted
        while rows were still QUEUED or stuck in SENDING (without a wamid).
        """
        active_campaigns = (
            db.query(Campaign)
            .filter(Campaign.status.in_(["QUEUED", "SENDING"]))
            .all()
        )
        resumed_ids = []
        for camp in active_campaigns:
            stuck = (
                db.query(WhatsAppMessage)
                .filter(
                    WhatsAppMessage.campaign_id == camp.id,
                    WhatsAppMessage.status == "SENDING",
                    WhatsAppMessage.whatsapp_message_id.is_(None),
                )
                .all()
            )
            for m in stuck:
                m.status = "QUEUED"
            has_queued = (
                db.query(WhatsAppMessage)
                .filter(WhatsAppMessage.campaign_id == camp.id, WhatsAppMessage.status == "QUEUED")
                .count()
            )
            if has_queued > 0:
                resumed_ids.append(camp.id)
            else:
                recompute_campaign_counts(db, camp)
        db.commit()
        return resumed_ids
