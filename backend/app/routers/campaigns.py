import os
import asyncio
from typing import List, Optional
from fastapi import APIRouter, BackgroundTasks, Depends, File, Header, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.orm import Session, joinedload

from app.database import get_db, SessionLocal
from app.models.models import Campaign, CampaignMedia, WhatsAppMessage, User
from app.schemas.schemas import (
    CampaignPreviewRequest,
    CampaignProgressDetailResponse,
    CampaignRecipientReportItem,
    CampaignSummaryResponse,
    ManualCampaignSendRequest,
    MediaUploadResponse,
)
from app.security.auth import get_current_user, require_super_admin
from app.security.rate_limit import rate_limiter, get_client_ip
from app.runtime_config import check_whatsapp_readiness
from app.services.campaign_service import (
    CampaignReadinessError,
    CampaignService,
    ConcurrentCampaignError,
    DuplicateWeekConfirmationError,
    serialize_campaign_summary,
)

router = APIRouter(prefix="/campaigns", tags=["Manual WhatsApp Campaigns"])

ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png"}
ALLOWED_IMAGE_MIME_TYPES = {"image/jpeg", "image/jpg", "image/png"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB Meta WhatsApp image limit


def _is_valid_image_signature(data: bytes, ext: str) -> bool:
    if ext in {".jpg", ".jpeg"}:
        return data.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    return False


@router.get("/readiness")
def get_campaign_readiness(
    has_image: bool = Query(False),
    template_name: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return check_whatsapp_readiness(db, has_image=has_image, template_name=template_name)


@router.post("/preview-recipients")
def preview_campaign_recipients(
    req: CampaignPreviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    try:
        return CampaignService.preview_campaign_recipients(
            db=db,
            targeting_mode=req.targeting_mode,
            category_ids=req.category_ids,
            batch_day=req.batch_day,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/media", response_model=MediaUploadResponse)
async def upload_campaign_image(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    filename = os.path.basename((file.filename or "").strip())
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Only JPG, JPEG, and PNG images are allowed.")

    content_type = (file.content_type or "").lower()
    if content_type and content_type not in ALLOWED_IMAGE_MIME_TYPES:
        raise HTTPException(status_code=400, detail="Invalid image MIME type. Only JPG, JPEG, and PNG are allowed.")

    chunks = []
    total_bytes = 0
    while True:
        chunk = await file.read(512 * 1024)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=400, detail="Image size exceeds Meta WhatsApp 5 MB limit.")
        chunks.append(chunk)
    data = b"".join(chunks)

    if not data:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    if not _is_valid_image_signature(data, ext):
        raise HTTPException(status_code=400, detail="File content does not match a valid JPG/PNG image.")

    normalized_mime = "image/png" if ext == ".png" else "image/jpeg"
    media = CampaignMedia(
        filename=filename,
        content_type=normalized_mime,
        size_bytes=len(data),
        data=data,
        uploaded_by_id=current_user.id,
    )
    db.add(media)
    db.commit()
    db.refresh(media)

    return MediaUploadResponse(
        media_id=media.id,
        filename=media.filename,
        content_type=media.content_type,
        size_bytes=media.size_bytes,
        preview_url=f"/api/campaigns/media/{media.id}",
    )


@router.get("/media/{media_id}")
def get_campaign_media(
    media_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    media = db.query(CampaignMedia).filter(CampaignMedia.id == media_id).first()
    if not media:
        raise HTTPException(status_code=404, detail="Media not found")
    return Response(content=media.data, media_type=media.content_type)


@router.get("", response_model=List[CampaignSummaryResponse])
def get_campaign_history(
    batch_day: str = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(Campaign).options(
        joinedload(Campaign.template),
        joinedload(Campaign.creator),
    )
    if batch_day:
        query = query.filter(Campaign.batch_day == batch_day.strip().upper())

    campaigns = query.order_by(Campaign.created_at.desc()).limit(100).all()
    results = [serialize_campaign_summary(db, c) for c in campaigns]
    db.commit()
    return results


@router.post("/send", response_model=CampaignSummaryResponse, status_code=status.HTTP_202_ACCEPTED)
async def send_manual_campaign(
    req: ManualCampaignSendRequest,
    background_tasks: BackgroundTasks,
    response: Response,
    x_idempotency_key: Optional[str] = Header(None, alias="X-Idempotency-Key"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    rate_limiter.check(
        key=f"send:{current_user.id}",
        max_attempts=15,
        window_seconds=900,
        detail="Too many campaign launch requests. Please wait a few minutes before starting another campaign.",
    )
    eff_key = x_idempotency_key or req.idempotency_key
    try:
        campaign, already_existed = CampaignService.create_manual_campaign(
            db=db,
            batch_day=req.batch_day,
            message_text=req.message_text,
            user=current_user,
            media_id=req.media_id,
            campaign_name=req.campaign_name,
            confirm_duplicate_week=req.confirm_duplicate_week,
            idempotency_key=eff_key,
            targeting_mode=req.targeting_mode,
            category_ids=req.category_ids,
            selected_customer_ids=req.selected_customer_ids,
            excluded_customer_ids=req.excluded_customer_ids,
            template_id=req.template_id,
            template_name=req.template_name,
            template_params=req.template_params,
            header_image_url=req.header_image_url,
        )
    except DuplicateWeekConfirmationError as dup_err:
        raise HTTPException(
            status_code=409,
            detail={
                "requires_confirmation": True,
                "batch_day": dup_err.batch_day,
                "week_key": dup_err.week_key,
                "prior_campaign_name": dup_err.prior_campaign_name,
                "message": str(dup_err),
            },
        )
    except ConcurrentCampaignError as conc_err:
        raise HTTPException(status_code=409, detail=str(conc_err))
    except CampaignReadinessError as ready_err:
        raise HTTPException(
            status_code=400,
            detail={
                "readiness_error": True,
                "blockers": ready_err.blockers,
                "message": str(ready_err),
            },
        )
    except ValueError as val_err:
        raise HTTPException(status_code=400, detail=str(val_err))

    if already_existed:
        response.status_code = status.HTTP_200_OK
        return serialize_campaign_summary(db, campaign, already_existed=True)

    # Schedule controlled async background dispatch using the active DB session factory
    session_factory = lambda: SessionLocal()
    # If dependency get_db is overridden (e.g., in pytest), reuse the overridden session factory cleanly
    from app.main import app as fastapi_app
    if get_db in fastapi_app.dependency_overrides:
        override_fn = fastapi_app.dependency_overrides[get_db]
        def _test_session_factory():
            gen = override_fn()
            return next(gen)
        session_factory = _test_session_factory

    background_tasks.add_task(
        CampaignService.process_campaign_dispatch,
        campaign.id,
        session_factory,
    )

    return serialize_campaign_summary(db, campaign, already_existed=False)


@router.get("/{campaign_id}/progress", response_model=CampaignProgressDetailResponse)
def get_campaign_progress(
    campaign_id: int,
    status_filter: str = Query(None),
    search: str = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    campaign = (
        db.query(Campaign)
        .options(joinedload(Campaign.template), joinedload(Campaign.creator))
        .filter(Campaign.id == campaign_id)
        .first()
    )
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")

    summary = serialize_campaign_summary(db, campaign)
    db.commit()

    msg_query = (
        db.query(WhatsAppMessage)
        .options(joinedload(WhatsAppMessage.customer))
        .filter(WhatsAppMessage.campaign_id == campaign_id)
    )
    if status_filter:
        msg_query = msg_query.filter(WhatsAppMessage.status == status_filter.strip().upper())

    msgs = msg_query.order_by(WhatsAppMessage.id.asc()).all()
    if search:
        q = search.strip().lower()
        msgs = [
            m for m in msgs
            if (m.customer and q in m.customer.customer_name.lower())
            or q in (m.phone_number or "").lower()
        ]

    recipients = [
        CampaignRecipientReportItem(
            id=m.id,
            customer_id=m.customer_id or 0,
            customer_name=m.customer.customer_name if m.customer else (m.customer_name_snapshot or "Customer"),
            original_mobile=m.customer.mobile if m.customer else None,
            phone_number=m.phone_number,
            status=m.status,
            whatsapp_message_id=m.whatsapp_message_id,
            error_code=m.error_code,
            failure_reason=m.failure_reason,
            retry_count=m.retry_count or 0,
            last_retry_at=m.last_retry_at,
            sent_at=m.sent_at,
            delivered_at=m.delivered_at,
            read_at=m.read_at,
            updated_at=m.updated_at,
        )
        for m in msgs
    ]

    return CampaignProgressDetailResponse(campaign=summary, recipients=recipients)


@router.post("/{campaign_id}/retry-failed", status_code=status.HTTP_202_ACCEPTED)
def retry_failed_campaign_messages(
    campaign_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    try:
        res = CampaignService.queue_failed_retries(db, campaign_id, current_user)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))

    if not res["success"]:
        raise HTTPException(status_code=400, detail=res["message"])

    session_factory = lambda: SessionLocal()
    from app.main import app as fastapi_app
    if get_db in fastapi_app.dependency_overrides:
        override_fn = fastapi_app.dependency_overrides[get_db]
        def _test_session_factory():
            gen = override_fn()
            return next(gen)
        session_factory = _test_session_factory

    background_tasks.add_task(
        CampaignService.process_campaign_dispatch,
        campaign_id,
        session_factory,
    )
    return res


@router.post("/{campaign_id}/archive", response_model=CampaignSummaryResponse)
def archive_campaign(
    campaign_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    campaign = (
        db.query(Campaign)
        .options(joinedload(Campaign.template), joinedload(Campaign.creator))
        .filter(Campaign.id == campaign_id)
        .first()
    )
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    campaign.status = "CANCELLED"
    summary = serialize_campaign_summary(db, campaign)
    db.commit()
    return summary


@router.post("/{campaign_id}/simulate-webhooks")
def simulate_campaign_webhooks(
    campaign_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    try:
        return CampaignService.simulate_mock_webhooks(db, campaign_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
