import asyncio
import datetime
from typing import Dict, Any, List, Optional
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.models.models import (
    Campaign, CampaignMedia, Customer, WhatsAppMessage, MessageTemplate,
    AuditLog, SystemNotification, User, BATCH_DAYS
)
from app.integrations.whatsapp_provider import (
    get_whatsapp_provider, dispatch_provider_batch, is_valid_phone, sanitize_template_param
)
from app.runtime_config import check_whatsapp_readiness, get_effective_whatsapp_config
from app.services.batch_service import compute_customer_validations, get_current_week_key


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
        "batch_day": c.batch_day or "UNASSIGNED",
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
    def create_manual_campaign(
        db: Session,
        batch_day: str,
        message_text: str,
        user: User,
        media_id: Optional[int] = None,
        campaign_name: Optional[str] = None,
        confirm_duplicate_week: bool = False,
        idempotency_key: Optional[str] = None,
    ) -> tuple[Campaign, bool]:
        day = batch_day.strip().upper()
        if day not in BATCH_DAYS:
            raise ValueError(f"Invalid day '{batch_day}'. Select Monday through Saturday.")

        clean_key = (idempotency_key or "").strip()[:64] or None
        if clean_key:
            existing_camp = db.query(Campaign).filter(Campaign.idempotency_key == clean_key).first()
            if existing_camp:
                return existing_camp, True

        # Prevent rapid double-click / concurrent in-flight campaigns for the same day
        active_cutoff = datetime.datetime.utcnow() - datetime.timedelta(minutes=15)
        in_flight = (
            db.query(Campaign)
            .filter(
                Campaign.batch_day == day,
                Campaign.status.in_(["QUEUED", "SENDING"]),
                Campaign.created_at >= active_cutoff,
            )
            .first()
        )
        if in_flight:
            raise ConcurrentCampaignError(
                f"A campaign for {day.title()} ('{in_flight.name}') is already in progress."
            )

        clean_msg = message_text.strip()
        if not clean_msg:
            raise ValueError("Promotional message cannot be empty.")

        # Short-window duplicate blast guard even if idempotency_key was omitted
        short_window = datetime.datetime.utcnow() - datetime.timedelta(seconds=30)
        recent_same = (
            db.query(Campaign)
            .filter(
                Campaign.batch_day == day,
                Campaign.created_by_id == user.id,
                Campaign.message_text == clean_msg,
                Campaign.media_id == media_id,
                Campaign.created_at >= short_window,
            )
            .first()
        )
        if recent_same:
            raise ConcurrentCampaignError(
                f"Identical campaign for {day.title()} was just submitted seconds ago. Please wait before re-sending."
            )

        media_obj: Optional[CampaignMedia] = None
        if media_id is not None:
            media_obj = db.query(CampaignMedia).filter(CampaignMedia.id == media_id).first()
            if not media_obj:
                raise ValueError("Uploaded image not found. Please upload JPG, JPEG, or PNG again.")

        # Check API & Marketing Template readiness
        readiness = check_whatsapp_readiness(db, has_image=(media_obj is not None))
        if not readiness["can_send"]:
            raise CampaignReadinessError(
                "; ".join(readiness["blockers"]),
                readiness["blockers"],
            )

        # Weekly duplicate guard — requires explicit confirmation if batch already sent this week
        week_key = get_current_week_key()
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

        # Compute global cross-batch & within-batch duplicate validations across ALL customers
        all_customers = db.query(Customer).order_by(Customer.batch_position.asc(), Customer.id.asc()).all()
        validations = compute_customer_validations(all_customers)

        # Select ONLY the customers assigned to the selected weekday batch
        recipients = [c for c in all_customers if c.batch_day == day]
        if not recipients:
            raise ValueError(f"No customers found in the {day.title()} batch.")

        cfg = get_effective_whatsapp_config(db)
        selected_template_name = (
            cfg["image_template_name"] if media_obj is not None else cfg["text_template_name"]
        )
        template = db.query(MessageTemplate).filter(
            MessageTemplate.template_name == selected_template_name
        ).first()

        now = datetime.datetime.utcnow()
        title = (campaign_name or "").strip() or f"{day.title()} Batch Campaign ({now.strftime('%d %b %Y')})"

        campaign = Campaign(
            name=title,
            description=clean_msg[:200],
            batch_day=day,
            message_text=clean_msg,
            template_id=template.id if template else None,
            template_name=selected_template_name,
            media_id=media_obj.id if media_obj else None,
            image_filename=media_obj.filename if media_obj else None,
            image_mime_type=media_obj.content_type if media_obj else None,
            meta_media_id=media_obj.meta_media_id if media_obj else None,
            week_key=week_key,
            idempotency_key=clean_key,
            audience_type=f"BATCH_{day}",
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

        # Deduplicate recipients both across batches & within this campaign so NO phone is ever billed twice
        seen_customer_ids = set()
        seen_valid_phones = set()

        for cust in recipients:
            if cust.id in seen_customer_ids:
                continue
            seen_customer_ids.add(cust.id)

            v = validations.get(cust.id)
            norm_phone = v["normalized_phone"] if v else cust.normalized_phone
            preview_text = f"Hello {cust.customer_name},\n\n{clean_msg}\n\nRegards,\nBALAJI TRADERS"

            if v and v["validation_status"] == "OPTED_OUT":
                msg_status = "SKIPPED"
                failure_reason = "Excluded: Customer opted out of WhatsApp promotional messages."
            elif v and v["validation_status"] == "INVALID_PHONE":
                msg_status = "SKIPPED"
                failure_reason = f"Excluded: Invalid Indian mobile number ({cust.mobile})."
            elif v and v["validation_status"] == "DUPLICATE":
                msg_status = "SKIPPED"
                failure_reason = f"Excluded: {v['duplicate_reason'] or 'Duplicate phone number'}."
            elif not is_valid_phone(norm_phone):
                msg_status = "SKIPPED"
                failure_reason = f"Excluded: Invalid Indian mobile number ({cust.mobile})."
            elif norm_phone in seen_valid_phones:
                msg_status = "SKIPPED"
                failure_reason = f"Excluded: Duplicate phone number ({norm_phone}) already queued in this campaign."
            else:
                seen_valid_phones.add(norm_phone)
                msg_status = "QUEUED"
                failure_reason = None

            db.add(WhatsAppMessage(
                customer_id=cust.id,
                phone_number=norm_phone or str(cust.mobile or ""),
                message_type="PROMOTION",
                batch_day=day,
                template_id=template.id if template else None,
                campaign_id=campaign.id,
                content_preview=preview_text,
                status=msg_status,
                failure_reason=failure_reason,
                scheduled_at=now,
            ))

        db.flush()
        recompute_campaign_counts(db, campaign)

        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="START_MANUAL_CAMPAIGN",
            entity_type="Campaign",
            entity_id=str(campaign.id),
            details={
                "batch_day": day,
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
            template_lang = cfg["template_language"]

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
                        for m in queued_msgs:
                            m.status = "FAILED"
                            m.failure_reason = err_reason
                            m.api_response_raw = up_res.get("raw_response")
                        campaign.error_summary = err_reason
                        campaign.status = "FAILED"
                        campaign.completed_at = datetime.datetime.utcnow()
                        recompute_campaign_counts(db, campaign)
                        db.commit()
                        return {"success": False, "message": err_reason}
                    campaign.meta_media_id = up_res["media_id"]
                    media_obj.meta_media_id = up_res["media_id"]
                    db.commit()

            # Controlled parallel chunks of 15 with 200ms pause between chunks
            chunk_size = 15
            clean_msg_param = sanitize_template_param(campaign.message_text or "")

            for i in range(0, len(queued_msgs), chunk_size):
                chunk = queued_msgs[i:i + chunk_size]
                payloads = []
                now = datetime.datetime.utcnow()

                for msg in chunk:
                    msg.status = "SENDING"
                    msg.sent_at = now
                    cust_name = msg.customer.customer_name if msg.customer else "Customer"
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
                            # The approved re_engagement template currently has
                            # exactly one body variable: {{1}} (customer name).
                            {"type": "text", "text": sanitize_template_param(cust_name)},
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
