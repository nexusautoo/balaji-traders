import datetime
import time
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.integrations.whatsapp_provider import (
    TemplateValidationError,
    get_whatsapp_provider,
    is_valid_e164_digits,
    is_valid_phone,
    normalize_phone_number,
    validate_and_build_template_components,
)
from app.models.models import (
    AuditLog,
    Campaign,
    CampaignMedia,
    Conversation,
    Customer,
    CustomerCategory,
    CustomerCategoryLink,
    InboxMessage,
    MessageTemplate,
    SystemNotification,
    User,
    WhatsAppMessage,
)
from app.runtime_config import get_effective_whatsapp_config

# Strict 23h 59m cutoff (safety margin against edge-second Meta rejections)
WINDOW_24H_SAFETY_SECONDS = (23 * 3600) + (59 * 60)  # 86,340 seconds


class WindowExpiredError(PermissionError):
    def __init__(
        self,
        message: str,
        last_incoming_at: Optional[datetime.datetime],
        expires_at: Optional[datetime.datetime],
    ):
        self.last_incoming_at = last_incoming_at
        self.expires_at = expires_at
        super().__init__(message)


def compute_window_state(
    last_incoming_meta_ts: Optional[int],
    now_unix: Optional[int] = None,
    last_outgoing_at: Optional[datetime.datetime] = None,
) -> Dict[str, Any]:
    """
    Compute the 24-hour chat window from the latest activity timestamp:
    either Meta's incoming customer message timestamp OR the latest outgoing API message timestamp.
    After 24 hours, the chat remains visible in read-only mode while free-form typing is locked.
    """
    now_ts = int(now_unix if now_unix is not None else time.time())
    inc_ts = int(last_incoming_meta_ts) if last_incoming_meta_ts else 0

    out_ts = 0
    if last_outgoing_at is not None:
        if last_outgoing_at.tzinfo is None:
            out_ts = int(last_outgoing_at.replace(tzinfo=datetime.timezone.utc).timestamp())
        else:
            out_ts = int(last_outgoing_at.astimezone(datetime.timezone.utc).timestamp())

    anchor_ts = max(inc_ts, out_ts)
    if anchor_ts <= 0:
        return {
            "is_window_open": False,
            "window_status": "EXPIRED",
            "last_incoming_meta_ts": None,
            "last_incoming_at": None,
            "window_expires_unix": None,
            "window_expires_at": None,
            "remaining_seconds": 0,
        }

    expires_unix = anchor_ts + WINDOW_24H_SAFETY_SECONDS
    remaining = max(0, expires_unix - now_ts)
    is_open = remaining > 0

    last_incoming_dt = (
        datetime.datetime.fromtimestamp(inc_ts, tz=datetime.timezone.utc).replace(tzinfo=None)
        if inc_ts > 0
        else datetime.datetime.fromtimestamp(anchor_ts, tz=datetime.timezone.utc).replace(tzinfo=None)
    )
    expires_dt = datetime.datetime.fromtimestamp(expires_unix, tz=datetime.timezone.utc).replace(tzinfo=None)

    return {
        "is_window_open": is_open,
        "window_status": "OPEN" if is_open else "EXPIRED",
        "last_incoming_meta_ts": inc_ts if inc_ts > 0 else anchor_ts,
        "last_incoming_at": last_incoming_dt,
        "window_expires_unix": expires_unix,
        "window_expires_at": expires_dt,
        "remaining_seconds": remaining,
    }


def extract_incoming_message_fields(incoming: Dict[str, Any]) -> Dict[str, Any]:
    """Safely extract text, media, interactive, button, or location details without crashing."""
    msg_type = str(incoming.get("type") or "text").strip().lower()
    text_body: Optional[str] = None
    caption: Optional[str] = None
    media_id: Optional[str] = None
    media_mime_type: Optional[str] = None
    media_filename: Optional[str] = None
    media_sha256: Optional[str] = None
    interactive_payload: Optional[Dict[str, Any]] = None
    preview = ""

    if msg_type == "text":
        text_body = ((incoming.get("text") or {}).get("body") or "").strip()
        preview = text_body or "[Empty Text]"
    elif msg_type in ("image", "video", "audio", "document", "sticker"):
        media_obj = incoming.get(msg_type) if isinstance(incoming.get(msg_type), dict) else {}
        media_id = media_obj.get("id")
        media_mime_type = media_obj.get("mime_type")
        media_filename = media_obj.get("filename")
        media_sha256 = media_obj.get("sha256")
        caption = (media_obj.get("caption") or "").strip() or None
        if msg_type == "audio" and media_obj.get("voice"):
            label = "Voice Note"
        elif msg_type == "document" and media_filename:
            label = f"Document: {media_filename}"
        else:
            label = msg_type.title()
        preview = caption or f"[{label}]"
        interactive_payload = media_obj or None
    elif msg_type == "location":
        loc = incoming.get("location") if isinstance(incoming.get("location"), dict) else {}
        interactive_payload = loc
        loc_label = loc.get("name") or loc.get("address") or ""
        lat = loc.get("latitude")
        lng = loc.get("longitude")
        coords = f"({lat}, {lng})" if lat is not None and lng is not None else ""
        preview = f"Location: {loc_label} {coords}".strip()
    elif msg_type == "button":
        btn = incoming.get("button") if isinstance(incoming.get("button"), dict) else {}
        interactive_payload = btn
        text_body = (btn.get("text") or btn.get("payload") or "").strip()
        preview = text_body or "[Button Reply]"
    elif msg_type == "interactive":
        inter = incoming.get("interactive") if isinstance(incoming.get("interactive"), dict) else {}
        interactive_payload = inter
        itype = inter.get("type")
        reply_obj = inter.get(itype) if itype and isinstance(inter.get(itype), dict) else {}
        text_body = (reply_obj.get("title") or reply_obj.get("id") or "").strip()
        preview = text_body or "[Interactive Reply]"
    elif msg_type == "reaction":
        react = incoming.get("reaction") if isinstance(incoming.get("reaction"), dict) else {}
        interactive_payload = react
        emoji = react.get("emoji") or ""
        preview = f"Reacted {emoji}".strip() or "[Reaction]"
    elif msg_type == "contacts":
        contacts_list = incoming.get("contacts")
        interactive_payload = {"contacts": contacts_list} if contacts_list is not None else None
        preview = "[Shared Contact]"
    else:
        preview = f"[{msg_type.upper()} message]"

    return {
        "message_type": msg_type,
        "text_body": text_body,
        "caption": caption,
        "media_id": media_id,
        "media_mime_type": media_mime_type,
        "media_filename": media_filename,
        "media_sha256": media_sha256,
        "interactive_payload": interactive_payload,
        "preview": preview,
    }


def _parse_meta_unix_ts(raw_ts: Any) -> int:
    try:
        ts_val = int(str(raw_ts).strip())
        if ts_val > 0:
            return ts_val
    except Exception:
        pass
    return int(time.time())


def _categories_for_customer(db: Session, customer_id: Optional[int]) -> List[Dict[str, Any]]:
    if not customer_id:
        return []
    rows = (
        db.query(CustomerCategory)
        .join(CustomerCategoryLink, CustomerCategoryLink.category_id == CustomerCategory.id)
        .filter(CustomerCategoryLink.customer_id == customer_id)
        .order_by(CustomerCategory.name.asc())
        .all()
    )
    return [{"id": c.id, "name": c.name, "color": c.color} for c in rows]


def _find_active_customer_by_phone(db: Session, phone: str) -> Optional[Customer]:
    if not phone:
        return None
    cust = (
        db.query(Customer)
        .filter(Customer.normalized_phone == phone, Customer.status != "DELETED")
        .order_by(Customer.id.asc())
        .first()
    )
    if not cust and phone.startswith("91") and len(phone) == 12:
        short_phone = phone[2:]
        cust = (
            db.query(Customer)
            .filter(Customer.normalized_phone == short_phone, Customer.status != "DELETED")
            .order_by(Customer.id.asc())
            .first()
        )
    return cust


def _sync_conversation_preview_from_history(db: Session, conv: Conversation) -> bool:
    """
    Backfill missing/stale conversation preview & incoming 24h anchor from existing
    InboxMessage and WhatsAppMessage rows (e.g. after opening New Chat on a campaign contact).
    """
    changed = False
    latest_inc = (
        db.query(InboxMessage)
        .filter(
            or_(
                InboxMessage.conversation_id == conv.id,
                InboxMessage.phone_number == conv.phone_number,
            )
        )
        .order_by(InboxMessage.meta_timestamp.desc(), InboxMessage.id.desc())
        .first()
    )
    latest_out = (
        db.query(WhatsAppMessage)
        .filter(
            or_(
                WhatsAppMessage.conversation_id == conv.id,
                WhatsAppMessage.phone_number == conv.phone_number,
            ),
            WhatsAppMessage.status != "SKIPPED",
        )
        .order_by(func.coalesce(WhatsAppMessage.sent_at, WhatsAppMessage.created_at).desc(), WhatsAppMessage.id.desc())
        .first()
    )

    if latest_inc:
        inc_dt = datetime.datetime.fromtimestamp(latest_inc.meta_timestamp, tz=datetime.timezone.utc).replace(tzinfo=None)
        if not conv.last_incoming_meta_ts or latest_inc.meta_timestamp > conv.last_incoming_meta_ts:
            conv.last_incoming_meta_ts = latest_inc.meta_timestamp
            conv.last_incoming_at = inc_dt
            changed = True
    else:
        inc_dt = None

    out_dt = (latest_out.sent_at or latest_out.created_at) if latest_out else None

    pick_dir = None
    pick_dt = None
    pick_preview = None
    pick_type = None
    if inc_dt and (not out_dt or inc_dt >= out_dt):
        pick_dir = "INCOMING"
        pick_dt = inc_dt
        pick_preview = latest_inc.text_body or latest_inc.caption or f"[{latest_inc.message_type.upper()}]"
        pick_type = latest_inc.message_type or "text"
    elif latest_out and out_dt:
        pick_dir = "OUTGOING"
        pick_dt = out_dt
        pick_preview = latest_out.content_preview or ""
        pick_type = "template" if (latest_out.template_id or latest_out.campaign_id) else "text"

    if pick_dt and (not conv.last_message_preview or not conv.last_message_at or pick_dt > conv.last_message_at):
        conv.last_message_preview = pick_preview[:500]
        conv.last_message_type = pick_type
        conv.last_message_direction = pick_dir
        conv.last_message_at = pick_dt
        changed = True

    return changed


class InboxService:
    @staticmethod
    def ingest_incoming_message(
        db: Session,
        incoming: Dict[str, Any],
        profile_names_by_wa_id: Optional[Dict[str, str]] = None,
        create_notification: bool = True,
        increment_unread: bool = True,
        fallback_from_phone: Optional[str] = None,
    ) -> Optional[InboxMessage]:
        wamid = str(incoming.get("id") or "").strip()
        from_raw = str(incoming.get("from") or fallback_from_phone or "").strip()
        from_phone = normalize_phone_number(from_raw)
        if not from_phone or not wamid:
            return None

        # Strict wamid idempotency check
        already = db.query(InboxMessage).filter(InboxMessage.wamid == wamid).first()
        if already:
            return None

        meta_ts = _parse_meta_unix_ts(incoming.get("timestamp"))
        incoming_dt = datetime.datetime.fromtimestamp(meta_ts, tz=datetime.timezone.utc).replace(tzinfo=None)
        parsed = extract_incoming_message_fields(incoming)

        profile_name = None
        if profile_names_by_wa_id:
            profile_name = (
                profile_names_by_wa_id.get(from_phone)
                or profile_names_by_wa_id.get(from_raw)
                or next((v for v in profile_names_by_wa_id.values() if v), None)
            )
            if profile_name:
                profile_name = " ".join(str(profile_name).split())[:255]

        # Match existing active customer by normalized 91XXXXXXXXXX or auto-create cleanly
        customer = _find_active_customer_by_phone(db, from_phone)
        if customer:
            if not customer.last_contact_at or incoming_dt > customer.last_contact_at:
                customer.last_contact_at = incoming_dt
            if profile_name and not customer.whatsapp_profile_name:
                customer.whatsapp_profile_name = profile_name
        else:
            display = profile_name or f"WhatsApp +{from_phone}"
            base_code = f"WA_{from_phone}"
            code = base_code
            suffix = 1
            while db.query(Customer.id).filter(Customer.customer_code == code).first():
                code = f"{base_code}_{suffix}"
                suffix += 1
            customer = Customer(
                customer_code=code,
                customer_name=display,
                ledger_name=display,
                whatsapp_profile_name=profile_name,
                mobile=from_phone,
                normalized_phone=from_phone,
                whatsapp_opt_in=True,
                opt_out=False,
                marketing_opt_in=True,
                opt_in_source="whatsapp_inbound",
                opt_in_timestamp=incoming_dt,
                last_contact_at=incoming_dt,
                created_by_role="whatsapp_inbound",
                status="ACTIVE",
                batch_day="UNASSIGNED",
            )
            db.add(customer)
            db.flush()

        # Respect explicit STOP/UNSUBSCRIBE opt-out keywords
        text_upper = (parsed["text_body"] or "").strip().upper()
        if text_upper in {"STOP", "UNSUBSCRIBE", "CANCEL", "OPTOUT"}:
            matching_customers = (
                db.query(Customer)
                .filter(Customer.normalized_phone == from_phone, Customer.status != "DELETED")
                .all()
            )
            for c in matching_customers:
                c.opt_out = True
                c.whatsapp_opt_in = False
                c.marketing_opt_in = False
                c.opt_in_source = "whatsapp_stop_keyword"

        # Find or create conversation thread
        conv = db.query(Conversation).filter(Conversation.phone_number == from_phone).first()
        display_name = customer.customer_name or profile_name or f"+{from_phone}"
        if not conv:
            conv = Conversation(
                customer_id=customer.id,
                phone_number=from_phone,
                customer_name=display_name,
                whatsapp_profile_name=profile_name,
                last_message_preview=parsed["preview"],
                last_message_type=parsed["message_type"],
                last_message_direction="INCOMING",
                last_message_at=incoming_dt,
                last_incoming_at=incoming_dt,
                last_incoming_meta_ts=meta_ts,
                unread_count=1 if increment_unread else 0,
            )
            db.add(conv)
            db.flush()
        else:
            conv.customer_id = customer.id
            conv.customer_name = display_name
            if profile_name:
                conv.whatsapp_profile_name = profile_name
            if not conv.last_incoming_meta_ts or meta_ts >= conv.last_incoming_meta_ts:
                conv.last_incoming_meta_ts = meta_ts
                conv.last_incoming_at = incoming_dt
            if not conv.last_message_at or incoming_dt >= conv.last_message_at:
                conv.last_message_preview = parsed["preview"]
                conv.last_message_type = parsed["message_type"]
                conv.last_message_direction = "INCOMING"
                conv.last_message_at = incoming_dt
            if increment_unread:
                conv.unread_count = (conv.unread_count or 0) + 1

        msg_row = InboxMessage(
            conversation_id=conv.id,
            customer_id=customer.id,
            phone_number=from_phone,
            wamid=wamid,
            message_type=parsed["message_type"],
            text_body=parsed["text_body"],
            caption=parsed["caption"],
            media_id=parsed["media_id"],
            media_mime_type=parsed["media_mime_type"],
            media_filename=parsed["media_filename"],
            media_sha256=parsed["media_sha256"],
            interactive_payload=parsed["interactive_payload"],
            raw_payload=incoming,
            meta_timestamp=meta_ts,
            received_at=datetime.datetime.utcnow(),
            is_read_by_staff=not increment_unread,
        )
        try:
            with db.begin_nested():
                db.add(msg_row)
                db.flush()
        except IntegrityError:
            return None

        # Create real in-app notification for both roles
        if create_notification:
            db.add(SystemNotification(
                recipient_role="ALL",
                title=f"New WhatsApp reply from {display_name}"[:250],
                message=f"{from_phone}: {parsed['preview'][:160]}",
                category="INBOX",
                is_read=False,
                link=f"/inbox?conversation={conv.id}",
            ))
        return msg_row

    @staticmethod
    def ingest_business_app_echo(
        db: Session,
        echo: Dict[str, Any],
        profile_names_by_wa_id: Optional[Dict[str, str]] = None,
        forced_to_phone: Optional[str] = None,
        status_override: Optional[str] = None,
    ) -> Optional[WhatsAppMessage]:
        """
        Ingest an outgoing message sent from the owner's WhatsApp Business mobile app
        via Meta Coexistence webhooks (`smb_message_echoes` / `history`).
        Does NOT open/extend the customer's 24-hour reply window or increment unread_count.
        """
        wamid = str(echo.get("id") or "").strip()
        to_raw = str(forced_to_phone or echo.get("to") or "").strip()
        to_phone = normalize_phone_number(to_raw)
        if (not to_phone or not is_valid_e164_digits(to_phone)) and profile_names_by_wa_id:
            for k in profile_names_by_wa_id.keys():
                cand = normalize_phone_number(k)
                if is_valid_e164_digits(cand):
                    to_phone = cand
                    break
        if not to_phone or not wamid:
            return None

        already = db.query(WhatsAppMessage).filter(WhatsAppMessage.whatsapp_message_id == wamid).first()
        if already:
            return None

        meta_ts = _parse_meta_unix_ts(echo.get("timestamp"))
        echo_dt = datetime.datetime.fromtimestamp(meta_ts, tz=datetime.timezone.utc).replace(tzinfo=None)
        parsed = extract_incoming_message_fields(echo)

        profile_name = None
        if profile_names_by_wa_id:
            profile_name = profile_names_by_wa_id.get(to_phone) or profile_names_by_wa_id.get(to_raw)
            if profile_name:
                profile_name = " ".join(str(profile_name).split())[:255]

        customer = _find_active_customer_by_phone(db, to_phone)
        if customer:
            if not customer.last_contact_at or echo_dt > customer.last_contact_at:
                customer.last_contact_at = echo_dt
            if profile_name and not customer.whatsapp_profile_name:
                customer.whatsapp_profile_name = profile_name
        else:
            display = profile_name or f"WhatsApp +{to_phone}"
            base_code = f"WA_{to_phone}"
            code = base_code
            suffix = 1
            while db.query(Customer.id).filter(Customer.customer_code == code).first():
                code = f"{base_code}_{suffix}"
                suffix += 1
            customer = Customer(
                customer_code=code,
                customer_name=display,
                ledger_name=display,
                whatsapp_profile_name=profile_name,
                mobile=to_phone,
                normalized_phone=to_phone,
                whatsapp_opt_in=True,
                opt_out=False,
                marketing_opt_in=True,
                opt_in_source="whatsapp_app_echo",
                opt_in_timestamp=echo_dt,
                last_contact_at=echo_dt,
                created_by_role="whatsapp_app_echo",
                status="ACTIVE",
                batch_day="UNASSIGNED",
            )
            db.add(customer)
            db.flush()

        display_name = customer.customer_name or profile_name or f"+{to_phone}"
        conv = db.query(Conversation).filter(Conversation.phone_number == to_phone).first()
        if not conv:
            conv = Conversation(
                customer_id=customer.id,
                phone_number=to_phone,
                customer_name=display_name,
                whatsapp_profile_name=profile_name,
                last_message_preview=parsed["preview"][:500],
                last_message_type=parsed["message_type"],
                last_message_direction="OUTGOING",
                last_message_at=echo_dt,
                unread_count=0,
            )
            db.add(conv)
            db.flush()
        else:
            conv.customer_id = customer.id
            conv.customer_name = display_name
            if not conv.last_message_at or echo_dt >= conv.last_message_at:
                conv.last_message_preview = parsed["preview"][:500]
                conv.last_message_type = parsed["message_type"]
                conv.last_message_direction = "OUTGOING"
                conv.last_message_at = echo_dt

        msg_status = str(status_override or "SENT").upper()
        if msg_status not in ("SUBMITTED", "SENT", "DELIVERED", "READ", "FAILED"):
            msg_status = "SENT"

        msg = WhatsAppMessage(
            customer_id=customer.id,
            conversation_id=conv.id,
            customer_name_snapshot=display_name,
            phone_number=to_phone,
            message_type="APP_ECHO",
            content_preview=parsed["preview"],
            meta_media_id=parsed["media_id"],
            whatsapp_message_id=wamid,
            status=msg_status,
            sent_at=echo_dt,
            delivered_at=echo_dt if msg_status in ("DELIVERED", "READ") else None,
            read_at=echo_dt if msg_status == "READ" else None,
        )
        try:
            with db.begin_nested():
                db.add(msg)
                db.flush()
        except IntegrityError:
            return None
        return msg

    @staticmethod
    def ingest_history_batch(
        db: Session,
        history_items: List[Dict[str, Any]],
        business_phone_raw: Optional[str] = None,
        profile_names_by_wa_id: Optional[Dict[str, str]] = None,
    ) -> Tuple[int, int]:
        """Process Coexistence `history` webhook chunks cleanly & idempotently."""
        biz_norm = normalize_phone_number(business_phone_raw or "")
        inc_count = 0
        echo_count = 0
        now_ts = int(time.time())

        for chunk in history_items or []:
            if not isinstance(chunk, dict):
                continue
            for thread in chunk.get("threads", []) or []:
                if not isinstance(thread, dict):
                    continue
                thread_phone = normalize_phone_number(thread.get("id") or "")
                for hmsg in thread.get("messages", []) or []:
                    if not isinstance(hmsg, dict):
                        continue
                    msg_from = normalize_phone_number(hmsg.get("from") or "")
                    msg_to = normalize_phone_number(hmsg.get("to") or "")
                    is_outgoing = bool(
                        (biz_norm and msg_from == biz_norm)
                        or (thread_phone and msg_to and msg_to == thread_phone and msg_from != thread_phone)
                    )
                    if is_outgoing:
                        hctx = hmsg.get("history_context") if isinstance(hmsg.get("history_context"), dict) else {}
                        row = InboxService.ingest_business_app_echo(
                            db=db,
                            echo=hmsg,
                            profile_names_by_wa_id=profile_names_by_wa_id,
                            forced_to_phone=thread_phone or msg_to,
                            status_override=hctx.get("status"),
                        )
                        if row:
                            echo_count += 1
                    else:
                        meta_ts = _parse_meta_unix_ts(hmsg.get("timestamp"))
                        recent = (now_ts - meta_ts) <= WINDOW_24H_SAFETY_SECONDS
                        row = InboxService.ingest_incoming_message(
                            db=db,
                            incoming=hmsg,
                            profile_names_by_wa_id=profile_names_by_wa_id,
                            create_notification=False,
                            increment_unread=recent,
                            fallback_from_phone=thread_phone,
                        )
                        if row:
                            inc_count += 1
        return inc_count, echo_count

    @staticmethod
    def ensure_conversation_for_customer(db: Session, customer_id: int) -> Conversation:
        cust = (
            db.query(Customer)
            .filter(Customer.id == customer_id, Customer.status != "DELETED")
            .first()
        )
        if not cust:
            raise ValueError("Customer not found.")
        phone = cust.normalized_phone or normalize_phone_number(cust.mobile)
        if not is_valid_e164_digits(phone):
            raise ValueError("Customer does not have a valid WhatsApp mobile number.")

        conv = db.query(Conversation).filter(Conversation.phone_number == phone).first()
        if conv:
            conv.customer_id = cust.id
            conv.customer_name = cust.customer_name
            _sync_conversation_preview_from_history(db, conv)
            db.commit()
            db.refresh(conv)
            return conv

        conv = Conversation(
            customer_id=cust.id,
            phone_number=phone,
            customer_name=cust.customer_name,
            whatsapp_profile_name=cust.whatsapp_profile_name,
            unread_count=0,
        )
        db.add(conv)
        db.flush()
        _sync_conversation_preview_from_history(db, conv)
        db.commit()
        db.refresh(conv)
        return conv

    @staticmethod
    def list_conversations(
        db: Session,
        filter_mode: str = "all",
        search: Optional[str] = None,
    ) -> Dict[str, Any]:
        convs = (
            db.query(Conversation)
            .options(joinedload(Conversation.customer))
            .order_by(
                func.coalesce(Conversation.last_message_at, Conversation.updated_at, Conversation.created_at).desc(),
                Conversation.id.desc(),
            )
            .all()
        )

        # Heal any threads missing previews (e.g. earlier New Chat threads before campaign backfill)
        backfilled = False
        for conv in convs:
            if not conv.last_message_preview:
                if _sync_conversation_preview_from_history(db, conv):
                    backfilled = True
        if backfilled:
            db.commit()
            convs.sort(
                key=lambda c: (c.last_message_at or c.updated_at or c.created_at or datetime.datetime.min, c.id),
                reverse=True,
            )

        cust_ids = [c.customer_id for c in convs if c.customer_id]
        cat_map: Dict[int, List[Dict[str, Any]]] = {cid: [] for cid in cust_ids}
        if cust_ids:
            rows = (
                db.query(CustomerCategoryLink.customer_id, CustomerCategory)
                .join(CustomerCategory, CustomerCategoryLink.category_id == CustomerCategory.id)
                .filter(CustomerCategoryLink.customer_id.in_(cust_ids))
                .order_by(CustomerCategory.name.asc())
                .all()
            )
            for cid, cat in rows:
                cat_map.setdefault(cid, []).append({"id": cat.id, "name": cat.name, "color": cat.color})

        now_unix = int(time.time())
        items = []
        total_unread = 0
        active_window_count = 0
        expired_window_count = 0

        for conv in convs:
            win = compute_window_state(conv.last_incoming_meta_ts, now_unix=now_unix, last_outgoing_at=conv.last_message_at)
            if win["is_window_open"]:
                active_window_count += 1
            else:
                expired_window_count += 1
            total_unread += int(conv.unread_count or 0)

            display_name = (
                (conv.customer.customer_name if conv.customer else None)
                or conv.customer_name
                or conv.whatsapp_profile_name
                or f"+{conv.phone_number}"
            )
            cats = cat_map.get(conv.customer_id, []) if conv.customer_id else []

            items.append({
                "id": conv.id,
                "customer_id": conv.customer_id,
                "customer_name": display_name,
                "phone_number": conv.phone_number,
                "whatsapp_profile_name": conv.whatsapp_profile_name,
                "categories": cats,
                "marketing_opt_in": (
                    bool(conv.customer.marketing_opt_in and not conv.customer.opt_out)
                    if conv.customer else True
                ),
                "last_message_preview": conv.last_message_preview or "",
                "last_message_type": conv.last_message_type or "text",
                "last_message_direction": conv.last_message_direction,
                "last_message_at": conv.last_message_at or conv.updated_at or conv.created_at,
                "unread_count": int(conv.unread_count or 0),
                **win,
            })

        fm = (filter_mode or "all").strip().lower()
        filtered = items
        if fm == "unread":
            filtered = [x for x in filtered if x["unread_count"] > 0]
        elif fm == "active_window":
            filtered = [x for x in filtered if x["is_window_open"]]
        elif fm == "expired_window":
            filtered = [x for x in filtered if not x["is_window_open"]]

        if search and search.strip():
            q = search.strip().lower()
            filtered = [
                x for x in filtered
                if q in (x["customer_name"] or "").lower()
                or q in (x["phone_number"] or "").lower()
                or q in (x["last_message_preview"] or "").lower()
                or any(q in c["name"].lower() for c in x["categories"])
            ]

        return {
            "conversations": filtered,
            "total_conversations": len(items),
            "total_unread": total_unread,
            "active_window_count": active_window_count,
            "expired_window_count": expired_window_count,
        }

    @staticmethod
    def get_conversation_thread(
        db: Session,
        conversation_id: int,
        mark_read: bool = True,
    ) -> Dict[str, Any]:
        conv = (
            db.query(Conversation)
            .options(joinedload(Conversation.customer))
            .filter(Conversation.id == conversation_id)
            .first()
        )
        if not conv:
            raise ValueError("Conversation not found.")

        if mark_read and (conv.unread_count or 0) > 0:
            conv.unread_count = 0
            db.query(InboxMessage).filter(
                InboxMessage.conversation_id == conversation_id,
                InboxMessage.is_read_by_staff.is_(False),
            ).update({InboxMessage.is_read_by_staff: True}, synchronize_session=False)
            db.commit()

        incoming_rows = (
            db.query(InboxMessage)
            .filter(
                or_(
                    InboxMessage.conversation_id == conversation_id,
                    InboxMessage.phone_number == conv.phone_number,
                )
            )
            .order_by(InboxMessage.meta_timestamp.asc(), InboxMessage.id.asc())
            .all()
        )
        outgoing_rows = (
            db.query(WhatsAppMessage)
            .options(joinedload(WhatsAppMessage.campaign), joinedload(WhatsAppMessage.template))
            .filter(
                or_(
                    WhatsAppMessage.conversation_id == conversation_id,
                    WhatsAppMessage.phone_number == conv.phone_number,
                ),
                WhatsAppMessage.status != "SKIPPED",
            )
            .order_by(func.coalesce(WhatsAppMessage.sent_at, WhatsAppMessage.created_at).asc(), WhatsAppMessage.id.asc())
            .all()
        )

        timeline: List[Dict[str, Any]] = []
        for inc in incoming_rows:
            ts_dt = datetime.datetime.fromtimestamp(inc.meta_timestamp, tz=datetime.timezone.utc).replace(tzinfo=None)
            timeline.append({
                "uid": f"in-{inc.id}",
                "id": inc.id,
                "direction": "INCOMING",
                "source": "CUSTOMER_REPLY",
                "message_type": inc.message_type,
                "content": inc.text_body or inc.caption or "",
                "caption": inc.caption,
                "media_id": inc.media_id,
                "media_mime_type": inc.media_mime_type,
                "media_filename": inc.media_filename,
                "media_proxy_url": f"/api/inbox/media/{inc.media_id}" if inc.media_id else None,
                "interactive_payload": inc.interactive_payload,
                "wamid": inc.wamid,
                "status": "RECEIVED",
                "meta_timestamp": inc.meta_timestamp,
                "timestamp": ts_dt,
                "sent_at": ts_dt,
                "delivered_at": None,
                "read_at": None,
                "failed_at": None,
                "failure_reason": None,
                "campaign_name": None,
                "template_name": None,
            })

        for out in outgoing_rows:
            ts_dt = out.sent_at or out.created_at
            src = (
                "CAMPAIGN"
                if out.campaign_id
                else "INBOX_TEMPLATE"
                if out.message_type == "INBOX_TEMPLATE"
                else "APP_ECHO"
                if out.message_type == "APP_ECHO"
                else "MANUAL_REPLY"
            )
            out_msg_type = "template" if (out.template_id or out.campaign_id) else "text"
            if out.meta_media_id and out.message_type in ("APP_ECHO", "INBOX_REPLY"):
                pv_lower = (out.content_preview or "").lower()
                if "[voice note]" in pv_lower or "[audio" in pv_lower:
                    out_msg_type = "audio"
                elif "[video" in pv_lower:
                    out_msg_type = "video"
                elif "[document" in pv_lower:
                    out_msg_type = "document"
                else:
                    out_msg_type = "image"

            timeline.append({
                "uid": f"out-{out.id}",
                "id": out.id,
                "direction": "OUTGOING",
                "source": src,
                "message_type": out_msg_type,
                "content": out.content_preview,
                "caption": None,
                "media_id": out.meta_media_id,
                "media_mime_type": None,
                "media_filename": None,
                "media_proxy_url": (
                    f"/api/campaigns/media/{out.campaign.media_id}"
                    if out.campaign and out.campaign.media_id
                    else f"/api/inbox/media/{out.meta_media_id}"
                    if out.meta_media_id and out.message_type in ("APP_ECHO", "INBOX_REPLY")
                    else None
                ),
                "interactive_payload": None,
                "wamid": out.whatsapp_message_id,
                "status": out.status,
                "meta_timestamp": None,
                "timestamp": ts_dt,
                "sent_at": out.sent_at,
                "delivered_at": out.delivered_at,
                "read_at": out.read_at,
                "failed_at": out.failed_at,
                "failure_reason": out.failure_reason,
                "campaign_name": out.campaign.name if out.campaign else None,
                "template_name": out.template.template_name if out.template else None,
            })

        timeline.sort(key=lambda item: (item["timestamp"] or datetime.datetime.min, item["uid"]))

        latest_activity_dt = conv.last_message_at
        if timeline and timeline[-1].get("timestamp"):
            last_tl_dt = timeline[-1]["timestamp"]
            if not latest_activity_dt or last_tl_dt > latest_activity_dt:
                latest_activity_dt = last_tl_dt
        win = compute_window_state(conv.last_incoming_meta_ts, last_outgoing_at=latest_activity_dt)
        display_name = (
            (conv.customer.customer_name if conv.customer else None)
            or conv.customer_name
            or conv.whatsapp_profile_name
            or f"+{conv.phone_number}"
        )
        cats = _categories_for_customer(db, conv.customer_id)

        return {
            "conversation": {
                "id": conv.id,
                "customer_id": conv.customer_id,
                "customer_name": display_name,
                "phone_number": conv.phone_number,
                "whatsapp_profile_name": conv.whatsapp_profile_name,
                "categories": cats,
                "marketing_opt_in": (
                    bool(conv.customer.marketing_opt_in and not conv.customer.opt_out)
                    if conv.customer else True
                ),
                "unread_count": int(conv.unread_count or 0),
                **win,
            },
            "messages": timeline,
        }

    @staticmethod
    async def send_freeform_reply(
        db: Session,
        conversation_id: int,
        message_text: str,
        user: User,
    ) -> Dict[str, Any]:
        conv = (
            db.query(Conversation)
            .options(joinedload(Conversation.customer))
            .filter(Conversation.id == conversation_id)
            .first()
        )
        if not conv:
            raise ValueError("Conversation not found.")

        clean_text = (message_text or "").strip()
        if not clean_text:
            raise ValueError("Reply message cannot be empty.")

        # Mandatory Backend 24-Hour Reply Window Enforcement (23h 59m cutoff)
        win = compute_window_state(conv.last_incoming_meta_ts, last_outgoing_at=conv.last_message_at)
        if not win["is_window_open"]:
            raise WindowExpiredError(
                "24-hour customer service reply window has expired (23h 59m safety cutoff). "
                "Send an approved WhatsApp template message instead.",
                last_incoming_at=win["last_incoming_at"],
                expires_at=win["window_expires_at"],
            )

        provider = get_whatsapp_provider(db)
        send_res = await provider.send_text_message(conv.phone_number, clean_text)

        now = datetime.datetime.utcnow()
        display_name = (
            (conv.customer.customer_name if conv.customer else None)
            or conv.customer_name
            or f"+{conv.phone_number}"
        )

        msg = WhatsAppMessage(
            customer_id=conv.customer_id,
            conversation_id=conv.id,
            customer_name_snapshot=display_name,
            phone_number=conv.phone_number,
            message_type="INBOX_REPLY",
            content_preview=clean_text,
            whatsapp_message_id=send_res.get("message_id"),
            status=send_res.get("status") or ("SUBMITTED" if send_res["success"] else "FAILED"),
            error_code=send_res.get("error_code"),
            failure_reason=send_res.get("failure_reason"),
            api_response_raw=send_res.get("raw_response"),
            sent_at=now if send_res["success"] else None,
            failed_at=now if not send_res["success"] else None,
            sent_by_user_id=user.id,
        )
        db.add(msg)

        if send_res["success"]:
            conv.last_message_preview = clean_text[:200]
            conv.last_message_type = "text"
            conv.last_message_direction = "OUTGOING"
            conv.last_message_at = now
            if conv.customer:
                conv.customer.last_contact_at = now

        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="INBOX_FREEFORM_REPLY",
            entity_type="Conversation",
            entity_id=str(conv.id),
            details={"phone": conv.phone_number, "success": send_res["success"]},
        ))
        db.commit()
        db.refresh(msg)

        if not send_res["success"]:
            raise RuntimeError(send_res.get("failure_reason") or "Failed to send WhatsApp reply.")

        return {
            "success": True,
            "message_id": msg.id,
            "wamid": msg.whatsapp_message_id,
            "status": msg.status,
            "window": win,
        }

    @staticmethod
    async def send_inbox_template(
        db: Session,
        conversation_id: int,
        template_id: int,
        user: User,
        template_params: Optional[List[str]] = None,
        header_image_url: Optional[str] = None,
        media_id: Optional[int] = None,
        message_text: Optional[str] = None,
    ) -> Dict[str, Any]:
        conv = (
            db.query(Conversation)
            .options(joinedload(Conversation.customer))
            .filter(Conversation.id == conversation_id)
            .first()
        )
        if not conv:
            raise ValueError("Conversation not found.")

        tmpl = (
            db.query(MessageTemplate)
            .filter(MessageTemplate.id == template_id, MessageTemplate.is_active.is_(True))
            .first()
        )
        if not tmpl:
            raise ValueError("Selected template not found or inactive.")
        if tmpl.approval_status != "APPROVED":
            raise ValueError(
                f"Template '{tmpl.template_name}' has status '{tmpl.approval_status}'. Only APPROVED templates can be sent."
            )

        cfg = get_effective_whatsapp_config(db)
        provider = get_whatsapp_provider(db)

        display_name = (
            (conv.customer.customer_name if conv.customer else None)
            or conv.customer_name
            or "Customer"
        )

        # Resolve optional uploaded media if image header
        resolved_meta_media_id = None
        if media_id is not None:
            media_obj = db.query(CampaignMedia).filter(CampaignMedia.id == media_id).first()
            if not media_obj:
                raise ValueError("Uploaded image not found.")
            if not media_obj.meta_media_id:
                up_res = await provider.upload_media(
                    file_bytes=media_obj.data,
                    content_type=media_obj.content_type,
                    filename=media_obj.filename,
                )
                if not up_res["success"]:
                    raise RuntimeError(up_res.get("failure_reason") or "Failed uploading template header image.")
                media_obj.meta_media_id = up_res["media_id"]
                db.flush()
            resolved_meta_media_id = media_obj.meta_media_id

        # Strict Meta 132000 pre-flight validation BEFORE hitting Meta API
        components = validate_and_build_template_components(
            template=tmpl,
            recipient_name=display_name,
            message_text=message_text,
            explicit_params=template_params,
            header_media_id=resolved_meta_media_id,
            header_image_url=header_image_url,
        )

        rendered_preview = tmpl.body_text or tmpl.template_name
        body_comp = next((c for c in components if c.get("type") == "body"), None)
        if body_comp:
            for idx, p in enumerate(body_comp.get("parameters", []), start=1):
                rendered_preview = rendered_preview.replace(f"{{{{{idx}}}}}", p.get("text", ""))

        send_res = await provider.send_template_message(
            recipient_phone=conv.phone_number,
            template_name=tmpl.template_name,
            language_code=tmpl.language or cfg["template_language"] or "en",
            components=components,
        )

        now = datetime.datetime.utcnow()
        msg = WhatsAppMessage(
            customer_id=conv.customer_id,
            conversation_id=conv.id,
            customer_name_snapshot=display_name,
            phone_number=conv.phone_number,
            message_type="INBOX_TEMPLATE",
            template_id=tmpl.id,
            content_preview=rendered_preview,
            whatsapp_message_id=send_res.get("message_id"),
            meta_media_id=resolved_meta_media_id,
            status=send_res.get("status") or ("SUBMITTED" if send_res["success"] else "FAILED"),
            error_code=send_res.get("error_code"),
            failure_reason=send_res.get("failure_reason"),
            api_response_raw=send_res.get("raw_response"),
            sent_at=now if send_res["success"] else None,
            failed_at=now if not send_res["success"] else None,
            sent_by_user_id=user.id,
        )
        db.add(msg)

        if send_res["success"]:
            conv.last_message_preview = f"[Template: {tmpl.template_name}] {rendered_preview[:120]}"
            conv.last_message_type = "template"
            conv.last_message_direction = "OUTGOING"
            conv.last_message_at = now
            if conv.customer:
                conv.customer.last_contact_at = now

        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="INBOX_TEMPLATE_SEND",
            entity_type="Conversation",
            entity_id=str(conv.id),
            details={"template": tmpl.template_name, "phone": conv.phone_number, "success": send_res["success"]},
        ))
        db.commit()
        db.refresh(msg)

        if not send_res["success"]:
            raise RuntimeError(send_res.get("failure_reason") or "Failed to send template message.")

        return {
            "success": True,
            "message_id": msg.id,
            "wamid": msg.whatsapp_message_id,
            "status": msg.status,
            "template_name": tmpl.template_name,
        }

    @staticmethod
    def delete_conversation(
        db: Session,
        conversation_id: int,
        user: User,
    ) -> Dict[str, Any]:
        conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
        if not conv:
            raise ValueError("Conversation not found")

        phone_snapshot = conv.phone_number
        # Delete incoming/echo inbox messages for this chat
        db.query(InboxMessage).filter(InboxMessage.conversation_id == conv.id).delete(
            synchronize_session=False
        )
        # Unlink outgoing campaign/manual WhatsAppMessage rows so campaign reports stay intact
        db.query(WhatsAppMessage).filter(WhatsAppMessage.conversation_id == conv.id).update(
            {WhatsAppMessage.conversation_id: None},
            synchronize_session=False,
        )
        db.delete(conv)
        db.add(AuditLog(
            user_id=user.id,
            user_name=user.full_name,
            action="INBOX_CONVERSATION_DELETE",
            entity_type="Conversation",
            entity_id=str(conversation_id),
            details={"phone": phone_snapshot},
        ))
        db.commit()
        return {
            "success": True,
            "deleted_conversation_id": conversation_id,
            "message": "Chat deleted from inbox.",
        }