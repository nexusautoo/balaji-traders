import os
import hmac
import datetime
import json

from fastapi import APIRouter, Request, Response, Query, Depends, HTTPException
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models.models import WhatsAppMessage, Campaign, WebhookEventLog
from app.integrations.whatsapp_provider import (
    MetaWhatsAppCloudProvider,
    normalize_phone_number,
)
from app.runtime_config import (
    get_effective_whatsapp_config,
    is_meta_app_secret_configured,
)
from app.services.campaign_service import recompute_campaign_counts
from app.services.inbox_service import InboxService


router = APIRouter(tags=["Webhooks"])

STATUS_PROGRESSION_RANK = {
    "QUEUED": 0,
    "SENDING": 1,
    "SUBMITTED": 2,
    "SENT": 3,
    "DELIVERED": 4,
    "READ": 5,
}


def _parse_status_dt(raw_ts, fallback: datetime.datetime) -> datetime.datetime:
    try:
        val = int(str(raw_ts).strip())
        if val > 0:
            return datetime.datetime.fromtimestamp(val, tz=datetime.timezone.utc).replace(tzinfo=None)
    except Exception:
        pass
    return fallback


@router.get("/webhooks/whatsapp")
@router.get("/webhook")
async def verify_whatsapp_webhook(
    request: Request,
    hub_mode: str = Query(None, alias="hub.mode"),
    hub_challenge: str = Query(None, alias="hub.challenge"),
    hub_verify_token: str = Query(None, alias="hub.verify_token"),
    db: Session = Depends(get_db),
):
    # Browser GET health inspection (no Meta challenge query params)
    if hub_mode is None and hub_verify_token is None and hub_challenge is None:
        return {
            "status": "webhook_endpoint_ready",
            "message": (
                "Meta WhatsApp webhook endpoint is online. Configure this Callback URL and your "
                "Verify Token in developers.facebook.com -> WhatsApp -> Configuration -> Webhook."
            ),
        }

    expected = settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN or ""

    if (
        hub_mode == "subscribe"
        and expected
        and hub_verify_token
        and hmac.compare_digest(hub_verify_token, expected)
    ):
        _record_webhook_log(
            db,
            http_status=200,
            signature_valid=True,
            event_summary="Meta webhook GET subscription verification succeeded",
        )
        return Response(
            content=hub_challenge or "",
            media_type="text/plain",
        )

    _record_webhook_log(
        db,
        http_status=403,
        signature_valid=False,
        event_summary="Meta webhook GET verification failed",
        error_detail=f"hub.mode={hub_mode!r}; verify token did not match WHATSAPP_WEBHOOK_VERIFY_TOKEN.",
    )
    raise HTTPException(
        status_code=403,
        detail="Verification token mismatch",
    )


def _record_webhook_log(
    db: Session,
    http_status: int,
    signature_valid: bool | None,
    messages_count: int = 0,
    statuses_count: int = 0,
    event_summary: str = "",
    error_detail: str | None = None,
):
    try:
        db.add(WebhookEventLog(
            http_status=http_status,
            signature_valid=signature_valid,
            messages_count=messages_count,
            statuses_count=statuses_count,
            event_summary=(event_summary or "")[:250] or None,
            error_detail=(error_detail or "")[:1000] or None,
        ))
        db.commit()
    except Exception:
        db.rollback()


@router.post("/webhooks/whatsapp")
@router.post("/webhook")
async def process_whatsapp_webhook(
    request: Request,
    db: Session = Depends(get_db),
):
    raw_body = await request.body()

    cfg = get_effective_whatsapp_config(db)

    is_prod = (
        settings.ENVIRONMENT.lower() == "production"
        or os.getenv("RENDER", "").lower() == "true"
    )

    must_verify_hmac = (
        is_prod
        or cfg["requested_provider"] == "meta"
        or is_meta_app_secret_configured(db)
    )

    sig_valid = True
    if must_verify_hmac:
        if not is_meta_app_secret_configured(db):
            _record_webhook_log(
                db,
                http_status=403,
                signature_valid=False,
                event_summary="Rejected: Meta App Secret missing",
                error_detail="WHATSAPP_APP_SECRET is not configured on Render or in Settings.",
            )
            raise HTTPException(
                status_code=403,
                detail="Meta App Secret is not configured for webhook verification",
            )

        sig_header = request.headers.get("X-Hub-Signature-256", "")
        verifier = MetaWhatsAppCloudProvider(app_secret=cfg["app_secret"])
        if not verifier.verify_webhook_signature(raw_body, sig_header):
            _record_webhook_log(
                db,
                http_status=403,
                signature_valid=False,
                event_summary="Rejected: Invalid X-Hub-Signature-256",
                error_detail="Signature header did not match configured WHATSAPP_APP_SECRET.",
            )
            raise HTTPException(
                status_code=403,
                detail="Invalid Meta webhook signature",
            )

    try:
        body = json.loads(raw_body.decode("utf-8"))
    except Exception:
        _record_webhook_log(db, http_status=200, signature_valid=sig_valid, event_summary="Ignored non-JSON payload")
        return {"status": "ignored"}

    touched_campaign_ids = set()
    now = datetime.datetime.utcnow()
    total_statuses = 0
    total_incoming = 0
    total_echoes = 0
    fields_seen = set()

    try:
        entries = body.get("entry", []) if isinstance(body, dict) else []

        for entry in entries:
            changes = entry.get("changes", []) if isinstance(entry, dict) else []

            for change in changes:
                if not isinstance(change, dict):
                    continue
                field_name = str(change.get("field") or "messages").strip()
                if field_name:
                    fields_seen.add(field_name)
                value = change.get("value", {})
                if not isinstance(value, dict):
                    continue

                biz_phone = str((value.get("metadata") or {}).get("display_phone_number") or "")

                # Build profile name lookup from Meta contacts[]
                profile_names_by_wa_id = {}
                for contact in value.get("contacts", []) or []:
                    if not isinstance(contact, dict):
                        continue
                    wa_raw = str(contact.get("wa_id") or "")
                    prof_name = ((contact.get("profile") or {}).get("name") or "").strip()
                    if prof_name:
                        norm_wa = normalize_phone_number(wa_raw)
                        if norm_wa:
                            profile_names_by_wa_id[norm_wa] = prof_name
                        if wa_raw:
                            profile_names_by_wa_id[wa_raw] = prof_name

                # 1. Handle delivery, read, and failure status callbacks (strict forward-only progression)
                for st in value.get("statuses", []) or []:
                    if not isinstance(st, dict):
                        continue
                    total_statuses += 1

                    wamid = st.get("id")
                    status_str = str(st.get("status", "")).upper()
                    event_dt = _parse_status_dt(st.get("timestamp"), now)

                    if status_str == "FAILED":
                        errors = st.get("errors", [])
                        if errors and isinstance(errors[0], dict):
                            err0 = errors[0]
                            print(
                                f"[META DELIVERY FAILURE] Message ID: {wamid} | "
                                f"Code: {err0.get('code')} | Title: {err0.get('title')} | "
                                f"Message: {err0.get('message')}"
                            )

                    msg = None
                    was_timeout_reconciled = False
                    if wamid:
                        msg = (
                            db.query(WhatsAppMessage)
                            .filter(WhatsAppMessage.whatsapp_message_id == wamid)
                            .first()
                        )
                        if not msg and status_str in ("SENT", "DELIVERED", "READ"):
                            rec_phone = normalize_phone_number(st.get("recipient_id", ""))
                            if rec_phone:
                                msg = (
                                    db.query(WhatsAppMessage)
                                    .filter(
                                        WhatsAppMessage.phone_number == rec_phone,
                                        WhatsAppMessage.error_code == "TIMEOUT_UNCONFIRMED",
                                        WhatsAppMessage.whatsapp_message_id.is_(None),
                                    )
                                    .order_by(WhatsAppMessage.id.desc())
                                    .first()
                                )
                                if msg:
                                    msg.whatsapp_message_id = wamid
                                    msg.error_code = None
                                    msg.failure_reason = None
                                    was_timeout_reconciled = True

                    if not msg:
                        continue

                    if status_str in ("SENT", "DELIVERED", "READ"):
                        if status_str == "SENT" and not msg.sent_at:
                            msg.sent_at = event_dt
                        elif status_str == "DELIVERED":
                            if not msg.delivered_at:
                                msg.delivered_at = event_dt
                        elif status_str == "READ":
                            if not msg.delivered_at:
                                msg.delivered_at = event_dt
                            if not msg.read_at:
                                msg.read_at = event_dt

                        if msg.status == "FAILED" and not was_timeout_reconciled:
                            pass
                        elif was_timeout_reconciled:
                            msg.status = status_str
                            msg.error_code = None
                            msg.failure_reason = None
                        else:
                            if STATUS_PROGRESSION_RANK.get(status_str, 0) > STATUS_PROGRESSION_RANK.get(msg.status, 0):
                                msg.status = status_str

                    elif status_str == "FAILED":
                        if msg.status not in ("DELIVERED", "READ"):
                            msg.status = "FAILED"
                            if not msg.failed_at:
                                msg.failed_at = event_dt
                            errors = st.get("errors", [])
                            if errors and isinstance(errors[0], dict):
                                error = errors[0]
                                code = str(error.get("code") or "")
                                title = error.get("title") or "Delivery failure"
                                detail_msg = (
                                    (error.get("error_data") or {}).get("details")
                                    or error.get("message")
                                    or ""
                                )
                                msg.error_code = code or None
                                if detail_msg:
                                    msg.failure_reason = f"[{code}] {title}: {detail_msg}".strip(": ")
                                else:
                                    msg.failure_reason = f"[{code}] {title}".strip()
                            else:
                                msg.failure_reason = msg.failure_reason or "Delivery failed"

                    if msg.campaign_id:
                        touched_campaign_ids.add(msg.campaign_id)

                # 2. Handle incoming customer messages (Inbox, 24h anchor, unknown auto-create, STOP opt-out)
                for incoming in value.get("messages", []) or []:
                    if not isinstance(incoming, dict):
                        continue
                    total_incoming += 1
                    InboxService.ingest_incoming_message(
                        db=db,
                        incoming=incoming,
                        profile_names_by_wa_id=profile_names_by_wa_id,
                    )

                # 3. Handle WhatsApp Business App Coexistence echoes (`smb_message_echoes`)
                for echo in value.get("message_echoes", []) or []:
                    if not isinstance(echo, dict):
                        continue
                    total_echoes += 1
                    InboxService.ingest_business_app_echo(
                        db=db,
                        echo=echo,
                        profile_names_by_wa_id=profile_names_by_wa_id,
                    )

                # 4. Handle WhatsApp Business App Coexistence history sync (`history`)
                hist_items = value.get("history", []) or []
                if isinstance(hist_items, list) and hist_items:
                    h_in, h_out = InboxService.ingest_history_batch(
                        db=db,
                        history_items=hist_items,
                        business_phone_raw=biz_phone,
                        profile_names_by_wa_id=profile_names_by_wa_id,
                    )
                    total_incoming += h_in
                    total_echoes += h_out

        # 5. Recalculate touched campaign counts
        if touched_campaign_ids:
            campaigns = (
                db.query(Campaign)
                .filter(Campaign.id.in_(touched_campaign_ids))
                .all()
            )
            for camp in campaigns:
                recompute_campaign_counts(db, camp)

        fields_label = ",".join(sorted(fields_seen)) or "messages"
        db.add(WebhookEventLog(
            http_status=200,
            signature_valid=sig_valid,
            messages_count=total_incoming + total_echoes,
            statuses_count=total_statuses,
            event_summary=(
                f"fields=[{fields_label}] Processed {total_incoming} incoming msg(s), "
                f"{total_echoes} app echo(es), {total_statuses} status update(s)"
            )[:250],
        ))
        db.commit()

    except Exception as exc:
        db.rollback()
        err_str = f"{type(exc).__name__}: {str(exc)}"
        print(f"[WHATSAPP WEBHOOK ERROR] {err_str}")
        _record_webhook_log(
            db,
            http_status=200,
            signature_valid=sig_valid,
            messages_count=total_incoming,
            statuses_count=total_statuses,
            event_summary="Webhook processing error",
            error_detail=err_str,
        )
        return {"status": "accepted"}

    return {"status": "success"}
