import time
import uuid
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.integrations.whatsapp_provider import (
    TemplateValidationError,
    get_template_requirements,
    get_whatsapp_provider,
    normalize_phone_number,
)
from app.models.models import Conversation, MessageTemplate, User
from app.runtime_config import get_effective_whatsapp_config
from app.schemas.schemas import (
    InboxReplyRequest,
    InboxTemplateSendRequest,
    SimulateIncomingRequest,
)
from app.security.auth import get_current_user
from app.services.inbox_service import InboxService, WindowExpiredError

router = APIRouter(prefix="/inbox", tags=["WhatsApp Inbox"])


@router.get("/unread-count")
def get_inbox_unread_count(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    unread = db.query(func.coalesce(func.sum(Conversation.unread_count), 0)).scalar() or 0
    return {"unread_count": int(unread)}


@router.get("/templates")
def get_approved_inbox_templates(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return ONLY active APPROVED templates safe for 1-on-1 Inbox fallback when 24h window expired."""
    cfg = get_effective_whatsapp_config(db)
    query = db.query(MessageTemplate).filter(
        MessageTemplate.is_active.is_(True),
        MessageTemplate.approval_status == "APPROVED",
    )
    if cfg["effective_provider"] == "meta":
        query = query.filter(~MessageTemplate.template_name.like("meta_tmpl_%"))

    tmpls = query.order_by(MessageTemplate.template_name.asc()).all()
    results = []
    for t in tmpls:
        reqs = get_template_requirements(t)
        results.append({
            "id": t.id,
            "template_name": t.template_name,
            "category": t.category,
            "language": t.language,
            "header_type": reqs["header_type"],
            "header_text": t.header_text,
            "body_text": reqs["body_text"],
            "footer_text": t.footer_text,
            "expected_body_count": reqs["expected_body_count"],
            "body_placeholders": reqs["body_placeholders"],
            "approval_status": t.approval_status,
        })
    return results


@router.get("/conversations")
def list_conversations(
    filter_mode: str = Query("all"),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return InboxService.list_conversations(db=db, filter_mode=filter_mode, search=search)


@router.post("/conversations/for-customer/{customer_id}")
def open_customer_conversation(
    customer_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        conv = InboxService.ensure_conversation_for_customer(db, customer_id)
        return {"conversation_id": conv.id, "phone_number": conv.phone_number}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/conversations/{conversation_id}")
def delete_conversation(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return InboxService.delete_conversation(
            db=db,
            conversation_id=conversation_id,
            user=current_user,
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get("/conversations/{conversation_id}/messages")
def get_conversation_messages(
    conversation_id: int,
    mark_read: bool = Query(True),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return InboxService.get_conversation_thread(
            db=db,
            conversation_id=conversation_id,
            mark_read=mark_read,
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/conversations/{conversation_id}/reply")
async def send_inbox_reply(
    conversation_id: int,
    req: InboxReplyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return await InboxService.send_freeform_reply(
            db=db,
            conversation_id=conversation_id,
            message_text=req.message_text,
            user=current_user,
        )
    except WindowExpiredError as win_err:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "WINDOW_EXPIRED",
                "message": str(win_err),
                "last_incoming_at": win_err.last_incoming_at.isoformat() if win_err.last_incoming_at else None,
                "expires_at": win_err.expires_at.isoformat() if win_err.expires_at else None,
            },
        )
    except ValueError as val_err:
        code = 404 if "not found" in str(val_err).lower() else 400
        raise HTTPException(status_code=code, detail=str(val_err))
    except RuntimeError as rt_err:
        raise HTTPException(status_code=502, detail=str(rt_err))


@router.post("/conversations/{conversation_id}/send-template")
async def send_inbox_template_message(
    conversation_id: int,
    req: InboxTemplateSendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return await InboxService.send_inbox_template(
            db=db,
            conversation_id=conversation_id,
            template_id=req.template_id,
            user=current_user,
            template_params=req.template_params,
            header_image_url=req.header_image_url,
            media_id=req.media_id,
            message_text=req.message_text,
        )
    except TemplateValidationError as tv_err:
        raise HTTPException(status_code=400, detail=str(tv_err))
    except ValueError as val_err:
        code = 404 if "not found" in str(val_err).lower() else 400
        raise HTTPException(status_code=code, detail=str(val_err))
    except RuntimeError as rt_err:
        raise HTTPException(status_code=502, detail=str(rt_err))


@router.get("/media/{media_id}")
async def proxy_whatsapp_media(
    media_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Securely stream Meta WhatsApp media without exposing tokens to the frontend."""
    clean_id = (media_id or "").strip()
    if not clean_id or len(clean_id) > 160:
        raise HTTPException(status_code=400, detail="Invalid media ID")

    provider = get_whatsapp_provider(db)
    res = await provider.fetch_media_content(clean_id)
    if not res.get("success"):
        raise HTTPException(status_code=404, detail=res.get("failure_reason") or "Media not found")

    mime = res.get("mime_type") or "application/octet-stream"
    return Response(
        content=res["content"],
        media_type=mime,
        headers={
            "Cache-Control": "private, max-age=300",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/simulate-incoming")
def simulate_incoming_webhook_sandbox(
    req: SimulateIncomingRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Sandbox/Mock helper only: test incoming customer replies & 24h window safely without touching Meta."""
    cfg = get_effective_whatsapp_config(db)
    if cfg["effective_provider"] != "mock":
        raise HTTPException(
            status_code=400,
            detail="Incoming message simulation is only allowed in Sandbox/Mock mode.",
        )

    norm_phone = normalize_phone_number(req.phone_number)
    if not norm_phone:
        raise HTTPException(status_code=400, detail="Invalid phone number.")

    meta_ts = int(time.time()) + int(req.timestamp_offset_seconds)
    wamid = f"wamid.SIM_IN_{uuid.uuid4().hex[:16]}"
    msg_type = (req.message_type or "text").strip().lower()
    incoming_payload = {
        "from": norm_phone,
        "id": wamid,
        "timestamp": str(meta_ts),
        "type": msg_type,
    }
    if msg_type == "text":
        incoming_payload["text"] = {"body": req.message_text or "Hello!"}
    elif msg_type == "image":
        incoming_payload["image"] = {
            "id": f"mock_in_img_{uuid.uuid4().hex[:8]}",
            "mime_type": "image/jpeg",
            "caption": req.message_text or "Sample product photo",
        }
    elif msg_type == "document":
        incoming_payload["document"] = {
            "id": f"mock_in_doc_{uuid.uuid4().hex[:8]}",
            "mime_type": "application/pdf",
            "filename": "order_list.pdf",
            "caption": req.message_text or "Please send quote",
        }

    profiles = {norm_phone: req.profile_name} if req.profile_name else {}
    row = InboxService.ingest_incoming_message(db, incoming_payload, profiles)
    db.commit()
    return {
        "success": True,
        "conversation_id": row.conversation_id if row else None,
        "wamid": wamid,
    }