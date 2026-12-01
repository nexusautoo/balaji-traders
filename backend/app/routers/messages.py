from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_
from typing import List, Optional
from datetime import datetime

from app.database import get_db
from app.models.models import WhatsAppMessage, Customer, User
from app.schemas.schemas import WhatsAppMessageResponse, ManualStatementSendRequest
from app.security.auth import get_current_user
from app.services.statement_service import StatementService

router = APIRouter(prefix="/messages", tags=["WhatsApp Messages"])

@router.get("", response_model=List[WhatsAppMessageResponse])
def get_messages(
    customer_id: Optional[int] = None,
    status: Optional[str] = None,
    message_type: Optional[str] = None,
    search: Optional[str] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(200, ge=1, le=2000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(WhatsAppMessage).options(joinedload(WhatsAppMessage.customer)).join(Customer)
    if customer_id:
        query = query.filter(WhatsAppMessage.customer_id == customer_id)
    if status:
        query = query.filter(WhatsAppMessage.status == status)
    if message_type:
        query = query.filter(WhatsAppMessage.message_type == message_type)
    if search:
        search_fmt = f"%{search}%"
        query = query.filter(
            or_(
                Customer.customer_name.ilike(search_fmt),
                WhatsAppMessage.phone_number.ilike(search_fmt),
                WhatsAppMessage.content_preview.ilike(search_fmt)
            )
        )

    messages = query.order_by(WhatsAppMessage.created_at.desc()).offset(skip).limit(limit).all()

    return [
        WhatsAppMessageResponse(
            id=m.id,
            customer_id=m.customer_id,
            customer_name=m.customer.customer_name if m.customer else None,
            phone_number=m.phone_number,
            message_type=m.message_type,
            template_id=m.template_id,
            campaign_id=m.campaign_id,
            festival_id=m.festival_id,
            content_preview=m.content_preview,
            whatsapp_message_id=m.whatsapp_message_id,
            status=m.status,
            failure_reason=m.failure_reason,
            retry_count=m.retry_count,
            scheduled_at=m.scheduled_at,
            sent_at=m.sent_at,
            delivered_at=m.delivered_at,
            created_at=m.created_at
        ) for m in messages
    ]

@router.post("/send-statement")
async def send_manual_statement(
    req: ManualStatementSendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    result = await StatementService.send_single_statement(
        db=db,
        customer_id=req.customer_id,
        triggered_by=current_user.full_name
    )
    if not result["success"]:
        raise HTTPException(status_code=400, detail=result.get("message") or result.get("failure_reason"))
    return result
