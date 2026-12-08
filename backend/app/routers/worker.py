import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models.models import Campaign, SystemNotification, User, WhatsAppMessage
from app.security.auth import require_super_admin
from app.services.campaign_service import recompute_campaign_counts, serialize_campaign_summary

router = APIRouter(prefix="/worker", tags=["External Playwright Worker"])


class WorkerMessageUpdate(BaseModel):
    message_id: int
    status: str = Field(..., pattern="^(SENT|DELIVERED|FAILED)$")
    whatsapp_message_id: Optional[str] = None
    error_code: Optional[str] = None
    failure_reason: Optional[str] = None


class WorkerReportRequest(BaseModel):
    updates: List[WorkerMessageUpdate] = Field(..., min_length=1, max_length=200)


@router.get("/pending")
def get_next_pending_campaign(
    campaign_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    """Fetch the active QUEUED/SENDING campaign and its remaining QUEUED recipients."""
    query = db.query(Campaign).filter(Campaign.status.in_(["QUEUED", "SENDING"]))
    if campaign_id is not None:
        query = query.filter(Campaign.id == campaign_id)

    campaigns = query.order_by(Campaign.id.asc()).all()
    target_campaign = None
    queued_msgs = []

    for camp in campaigns:
        msgs = (
            db.query(WhatsAppMessage)
            .options(joinedload(WhatsAppMessage.customer))
            .filter(
                WhatsAppMessage.campaign_id == camp.id,
                WhatsAppMessage.status == "QUEUED",
            )
            .order_by(WhatsAppMessage.id.asc())
            .all()
        )
        if msgs:
            target_campaign = camp
            queued_msgs = msgs
            break

    if not target_campaign:
        return {"has_work": False, "campaign": None, "messages": []}

    now = datetime.datetime.utcnow()
    if target_campaign.status == "QUEUED":
        target_campaign.status = "SENDING"
    target_campaign.worker_heartbeat_at = now
    db.commit()

    raw_body = (target_campaign.message_text or "").strip()
    items = []
    for m in queued_msgs:
        cust_name = m.customer.customer_name if m.customer else "Customer"
        items.append({
            "message_id": m.id,
            "customer_id": m.customer_id,
            "customer_name": cust_name,
            "phone_number": m.phone_number,
            "rendered_text": f"Hello {cust_name},\n\n{raw_body}\n\nRegards,\nBALAJI TRADERS",
        })

    return {
        "has_work": True,
        "campaign": {
            "id": target_campaign.id,
            "name": target_campaign.name,
            "batch_day": target_campaign.batch_day,
            "message_text": raw_body,
            "media_id": target_campaign.media_id,
            "image_filename": target_campaign.image_filename,
            "image_preview_url": f"/api/campaigns/media/{target_campaign.media_id}" if target_campaign.media_id else None,
        },
        "messages": items,
    }


@router.post("/campaigns/{campaign_id}/report")
def report_worker_progress(
    campaign_id: int,
    req: WorkerReportRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    """Update individual recipient SENT/FAILED statuses from the local Playwright worker."""
    campaign = (
        db.query(Campaign)
        .options(joinedload(Campaign.template), joinedload(Campaign.creator))
        .filter(Campaign.id == campaign_id)
        .first()
    )
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    was_finished = campaign.status in ("COMPLETED", "PARTIAL", "FAILED")
    msg_ids = [u.message_id for u in req.updates]
    db_msgs = {
        m.id: m
        for m in db.query(WhatsAppMessage)
        .filter(
            WhatsAppMessage.campaign_id == campaign_id,
            WhatsAppMessage.id.in_(msg_ids),
        )
        .all()
    }

    now = datetime.datetime.utcnow()
    updated_count = 0

    for item in req.updates:
        msg = db_msgs.get(item.message_id)
        if not msg:
            continue

        st = item.status.upper()
        if st in ("SENT", "DELIVERED"):
            msg.status = st
            msg.sent_at = msg.sent_at or now
            if st == "DELIVERED":
                msg.delivered_at = msg.delivered_at or now
            msg.whatsapp_message_id = item.whatsapp_message_id or f"pw.{msg.phone_number}.{msg.id}"
            msg.error_code = None
            msg.failure_reason = None
            updated_count += 1
        elif st == "FAILED":
            msg.status = "FAILED"
            msg.error_code = item.error_code or "PLAYWRIGHT_FAILED"
            msg.failure_reason = (item.failure_reason or "Failed to send via WhatsApp Web")[:300]
            updated_count += 1

    campaign.worker_heartbeat_at = now
    recompute_campaign_counts(db, campaign)

    if not was_finished and campaign.pending_count == 0 and campaign.target_count > 0:
        db.add(SystemNotification(
            recipient_role="ALL",
            title=f"{(campaign.batch_day or '').title()} Campaign Finished",
            message=(
                f"Campaign '{campaign.name}': {campaign.sent_count} sent, "
                f"{campaign.failed_count} failed out of {campaign.target_count} recipients."
            ),
            category="WHATSAPP",
            is_read=False,
        ))

    db.commit()
    summary = serialize_campaign_summary(db, campaign)

    return {
        "success": True,
        "updated_count": updated_count,
        "campaign": summary,
    }
