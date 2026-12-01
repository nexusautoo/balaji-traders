from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List

from app.database import get_db
from app.models.models import FestivalGreeting, MessageTemplate, User
from app.schemas.schemas import FestivalGreetingCreate, FestivalGreetingResponse
from app.security.auth import require_super_admin
from app.services.festival_service import FestivalService

router = APIRouter(prefix="/festivals", tags=["Festival Greetings"])

@router.get("", response_model=List[FestivalGreetingResponse])
def get_festivals(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    festivals = db.query(FestivalGreeting).order_by(FestivalGreeting.festival_date.asc()).all()
    return [
        FestivalGreetingResponse(
            id=f.id,
            name=f.name,
            description=f.description,
            festival_date=f.festival_date,
            scheduled_time=f.scheduled_time,
            template_id=f.template_id,
            template_name=f.template.template_name if f.template else None,
            audience_type=f.audience_type,
            is_active=f.is_active,
            status=f.status,
            sent_count=f.sent_count,
            delivered_count=f.delivered_count,
            failed_count=f.failed_count,
            created_at=f.created_at
        ) for f in festivals
    ]

@router.post("", response_model=FestivalGreetingResponse)
def create_festival(
    req: FestivalGreetingCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    template = db.query(MessageTemplate).filter(MessageTemplate.id == req.template_id).first()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")

    festival = FestivalGreeting(
        name=req.name,
        description=req.description,
        festival_date=req.festival_date,
        scheduled_time=req.scheduled_time,
        template_id=req.template_id,
        audience_type=req.audience_type,
        is_active=True,
        status="SCHEDULED"
    )
    db.add(festival)
    db.commit()
    db.refresh(festival)

    return FestivalGreetingResponse(
        id=festival.id,
        name=festival.name,
        description=festival.description,
        festival_date=festival.festival_date,
        scheduled_time=festival.scheduled_time,
        template_id=festival.template_id,
        template_name=template.template_name,
        audience_type=festival.audience_type,
        is_active=festival.is_active,
        status=festival.status,
        sent_count=0,
        delivered_count=0,
        failed_count=0,
        created_at=festival.created_at
    )

@router.post("/{festival_id}/dispatch")
async def dispatch_festival(
    festival_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    result = await FestivalService.dispatch_festival_greeting(db, festival_id, current_user)
    if not result["success"]:
        raise HTTPException(status_code=400, detail=result.get("message"))
    return result
