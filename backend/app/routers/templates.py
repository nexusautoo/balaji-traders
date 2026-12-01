from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List

from app.database import get_db
from app.models.models import MessageTemplate, User
from app.schemas.schemas import MessageTemplateCreate, MessageTemplateUpdate, MessageTemplateResponse
from app.security.auth import get_current_user, require_super_admin

router = APIRouter(prefix="/templates", tags=["Message Templates"])

@router.get("", response_model=List[MessageTemplateResponse])
def get_templates(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    return db.query(MessageTemplate).order_by(MessageTemplate.template_name.asc()).all()

@router.post("", response_model=MessageTemplateResponse)
def create_template(
    req: MessageTemplateCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    existing = db.query(MessageTemplate).filter(MessageTemplate.template_name == req.template_name).first()
    if existing:
        raise HTTPException(status_code=400, detail="Template name already exists")

    tmpl = MessageTemplate(
        template_name=req.template_name,
        meta_template_id=req.meta_template_id or f"meta_{req.template_name}",
        category=req.category,
        language=req.language,
        header_text=req.header_text,
        body_text=req.body_text,
        footer_text=req.footer_text,
        variables=req.variables,
        approval_status=req.approval_status,
        is_active=True
    )
    db.add(tmpl)
    db.commit()
    db.refresh(tmpl)
    return tmpl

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

    if req.header_text is not None:
        tmpl.header_text = req.header_text
    if req.body_text is not None:
        tmpl.body_text = req.body_text
    if req.footer_text is not None:
        tmpl.footer_text = req.footer_text
    if req.variables is not None:
        tmpl.variables = req.variables
    if req.approval_status is not None:
        tmpl.approval_status = req.approval_status
    if req.is_active is not None:
        tmpl.is_active = req.is_active

    db.commit()
    db.refresh(tmpl)
    return tmpl
