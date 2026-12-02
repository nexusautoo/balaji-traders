from fastapi import APIRouter, Request, Response, Query, Depends, HTTPException
from sqlalchemy.orm import Session
import datetime
import json

from app.config import settings
from app.database import get_db
from app.models.models import WhatsAppMessage, Customer, Campaign
from app.integrations.whatsapp_provider import get_whatsapp_provider, normalize_phone_number
from app.runtime_config import get_effective_whatsapp_config, is_meta_app_secret_configured
from app.services.campaign_service import recompute_campaign_counts

router = APIRouter(prefix="/webhooks", tags=["Webhooks"])


@router.get("/whatsapp")
async def verify_whatsapp_webhook(
    request: Request,
    hub_mode: str = Query(None, alias="hub.mode"),
    hub_challenge: str = Query(None, alias="hub.challenge"),
    hub_verify_token: str = Query(None, alias="hub.verify_token")
):
    if hub_mode == "subscribe" and hub_verify_token == settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN:
        print("[INFO] Meta WhatsApp Webhook verified successfully.")
        return Response(content=hub_challenge, media_type="text/plain")
    raise HTTPException(status_code=403, detail="Verification token mismatch")


@router.post("/whatsapp")
async def process_whatsapp_webhook(
    request: Request,
    db: Session = Depends(get_db)
):
    raw_body = await request.body()

    cfg = get_effective_whatsapp_config(db)
    if cfg["effective_provider"] == "meta" and is_meta_app_secret_configured(db):
        sig_header = request.headers.get("X-Hub-Signature-256", "")
        provider = get_whatsapp_provider(db)
        if not provider.verify_webhook_signature(raw_body, sig_header):
            raise HTTPException(status_code=403, detail="Invalid Meta webhook signature")

    try:
        body = json.loads(raw_body.decode("utf-8"))
    except Exception:
        return {"status": "ignored"}

    touched_campaign_ids = set()
    now = datetime.datetime.utcnow()

    entries = body.get("entry", [])
    for entry in entries:
        changes = entry.get("changes", [])
        for change in changes:
            value = change.get("value", {})

            # 1. Handle delivery & read status callbacks
            for st in value.get("statuses", []):
                wamid = st.get("id")
                status_str = st.get("status", "").upper()  # SENT, DELIVERED, READ, FAILED

                if wamid:
                    msg = db.query(WhatsAppMessage).filter(WhatsAppMessage.whatsapp_message_id == wamid).first()
                    if msg:
                        if status_str in ["SENT", "DELIVERED", "READ"]:
                            # Preserve forward progression: SUBMITTED -> SENT -> DELIVERED -> READ
                            rank = {"QUEUED": 0, "SENDING": 1, "SUBMITTED": 2, "SENT": 3, "DELIVERED": 4, "READ": 5}
                            if rank.get(status_str, 0) >= rank.get(msg.status, 0):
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
                        elif status_str == "FAILED":
                            msg.status = "FAILED"
                            errors = st.get("errors", [])
                            err_desc = errors[0].get("title", "Delivery failure") if errors else "Delivery failed"
                            msg.failure_reason = err_desc
                        if msg.campaign_id:
                            touched_campaign_ids.add(msg.campaign_id)

            # 2. Handle customer opt-out replies ("STOP" / "UNSUBSCRIBE")
            for incoming in value.get("messages", []):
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
    return {"status": "success"}
