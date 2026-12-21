import os
import hmac
import datetime
import json
from fastapi import APIRouter, Request, Response, Query, Depends, HTTPException
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models.models import WhatsAppMessage, Customer, Campaign
from app.integrations.whatsapp_provider import MetaWhatsAppCloudProvider, normalize_phone_number
from app.runtime_config import get_effective_whatsapp_config, is_meta_app_secret_configured
from app.services.campaign_service import recompute_campaign_counts

router = APIRouter(tags=["Webhooks"])


@router.get("/webhooks/whatsapp")
@router.get("/webhook")
async def verify_whatsapp_webhook(
    request: Request,
    hub_mode: str = Query(None, alias="hub.mode"),
    hub_challenge: str = Query(None, alias="hub.challenge"),
    hub_verify_token: str = Query(None, alias="hub.verify_token")
):
    expected = settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN or ""
    if (
        hub_mode == "subscribe"
        and expected
        and hub_verify_token
        and hmac.compare_digest(hub_verify_token, expected)
    ):
        return Response(content=hub_challenge or "", media_type="text/plain")
    raise HTTPException(status_code=403, detail="Verification token mismatch")


@router.post("/webhooks/whatsapp")
@router.post("/webhook")
async def process_whatsapp_webhook(
    request: Request,
    db: Session = Depends(get_db)
):
    raw_body = await request.body()

    cfg = get_effective_whatsapp_config(db)
    is_prod = settings.ENVIRONMENT.lower() == "production" or os.getenv("RENDER", "").lower() == "true"
    must_verify_hmac = (
        is_prod
        or cfg["requested_provider"] == "meta"
        or is_meta_app_secret_configured(db)
    )
    if must_verify_hmac:
        if not is_meta_app_secret_configured(db):
            raise HTTPException(status_code=403, detail="Meta App Secret is not configured for webhook verification")
        sig_header = request.headers.get("X-Hub-Signature-256", "")
        verifier = MetaWhatsAppCloudProvider(app_secret=cfg["app_secret"])
        if not verifier.verify_webhook_signature(raw_body, sig_header):
            raise HTTPException(status_code=403, detail="Invalid Meta webhook signature")

    try:
        body = json.loads(raw_body.decode("utf-8"))
    except Exception:
        return {"status": "ignored"}

    touched_campaign_ids = set()
    now = datetime.datetime.utcnow()

    try:
        entries = body.get("entry", []) if isinstance(body, dict) else []
        for entry in entries:
            changes = entry.get("changes", []) if isinstance(entry, dict) else []
            for change in changes:
                value = change.get("value", {}) if isinstance(change, dict) else {}

                # 1. Handle delivery & read status callbacks
                for st in value.get("statuses", []) or []:
                    if not isinstance(st, dict):
                        continue
                    wamid = st.get("id")
                    status_str = str(st.get("status", "")).upper()  # SENT, DELIVERED, READ, FAILED
                    print(
    f"[WHATSAPP WEBHOOK] "
    f"Message ID: {wamid} | "
    f"Status: {status_str} | "
    f"Matched: checking database"
)

                    msg = None
                    if wamid:
                        msg = db.query(WhatsAppMessage).filter(WhatsAppMessage.whatsapp_message_id == wamid).first()
                        if not msg and status_str in ["SENT", "DELIVERED", "READ"]:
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

                    if msg:
                        if status_str in ["SENT", "DELIVERED", "READ"]:
                            # Enforce strict status rank: QUEUED < SENDING < SUBMITTED < SENT < DELIVERED < READ
                            rank = {"QUEUED": 0, "SENDING": 1, "SUBMITTED": 2, "SENT": 3, "DELIVERED": 4, "READ": 5}
                            was_reconciled_timeout = (msg.status == "FAILED" and msg.error_code is None)
                            if msg.status != "FAILED" or was_reconciled_timeout or status_str in ("DELIVERED", "READ"):
                                if msg.status == "FAILED":
                                    msg.status = status_str
                                    msg.error_code = None
                                    msg.failure_reason = None
                                elif rank.get(status_str, 0) >= rank.get(msg.status, 0):
                                    msg.status = status_str
                            if status_str == "SENT" and not msg.sent_at:
                                msg.sent_at = now
                            if status_str == "DELIVERED" and not msg.delivered_at:
                                msg.delivered_at = now
                            if status_str == "READ":
                                if not msg.delivered_at:
                                    msg.delivered_at = now
                                if not msg.read_at:
                                    msg.read_at = now
                        elif status_str == "FAILED" and msg.status not in ("DELIVERED", "READ"):
                            msg.status = "FAILED"
                            errors = st.get("errors", [])
                            if errors and isinstance(errors[0], dict):
                                code = str(errors[0].get("code") or "")
                                title = errors[0].get("title") or "Delivery failure"
                                detail_msg = (errors[0].get("error_data") or {}).get("details") or errors[0].get("message") or ""
                                msg.error_code = code or None
                                msg.failure_reason = f"[{code}] {title}: {detail_msg}".strip(": ") if detail_msg else f"[{code}] {title}".strip()
                            else:
                                msg.failure_reason = "Delivery failed"
                        if msg.campaign_id:
                            touched_campaign_ids.add(msg.campaign_id)

                # 2. Handle customer opt-out replies ("STOP" / "UNSUBSCRIBE")
                for incoming in value.get("messages", []) or []:
                    if not isinstance(incoming, dict):
                        continue
                    from_phone = normalize_phone_number(incoming.get("from", ""))
                    text_body = (incoming.get("text", {}) or {}).get("body", "").strip().upper()
                    if from_phone and text_body in {"STOP", "UNSUBSCRIBE", "CANCEL", "OPTOUT"}:
                        customers = db.query(Customer).filter(Customer.normalized_phone == from_phone).all()
                        for cust in customers:
                            cust.opt_out = True

        if touched_campaign_ids:
            campaigns = db.query(Campaign).filter(Campaign.id.in_(touched_campaign_ids)).all()
            for camp in campaigns:
                recompute_campaign_counts(db, camp)

        db.commit()
    except Exception:
        db.rollback()
        return {"status": "accepted"}

    return {"status": "success"}
