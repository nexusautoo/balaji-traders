from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List

from app.database import get_db
from app.models.models import MessageTemplate, User
from app.runtime_config import get_effective_whatsapp_config
from app.schemas.schemas import MessageTemplateUpdate, MessageTemplateResponse
from app.security.auth import require_super_admin

router = APIRouter(prefix="/templates", tags=["Message Templates"])


@router.get("", response_model=List[MessageTemplateResponse])
def get_templates(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    cfg = get_effective_whatsapp_config(db)
    query = db.query(MessageTemplate).filter(
        MessageTemplate.category.in_(["MARKETING", "UTILITY"]),
        MessageTemplate.is_active.is_(True),
    )
    if cfg["effective_provider"] == "meta":
        query = query.filter(~MessageTemplate.template_name.like("meta_tmpl_%"))
    return query.order_by(MessageTemplate.template_name.asc()).all()


@router.put("/{template_id}", response_model=MessageTemplateResponse)
def update_template(
    template_id: int,
    req: MessageTemplateUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    tmpl = db.query(MessageTemplate).filter(MessageTemplate.id == template_id).first()
    if not tmpl:
        raise HTTPException(status_code=404, detail="Template not found")

    if req.meta_template_id is not None:
        tmpl.meta_template_id = req.meta_template_id
    if req.language is not None:
        tmpl.language = req.language
    if req.body_text is not None:
        tmpl.body_text = req.body_text
    if req.approval_status is not None:
        requested_status = req.approval_status.upper()
        if requested_status == "APPROVED":
            raise HTTPException(
                status_code=400,
                detail="Manual template approval is disabled. Use 'Sync Meta Templates' to pull verified APPROVED status from Meta WhatsApp Manager.",
            )
        tmpl.approval_status = requested_status
    if req.is_active is not None:
        tmpl.is_active = req.is_active

    db.commit()
    db.refresh(tmpl)
    return tmpl
