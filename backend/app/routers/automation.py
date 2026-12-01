from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from typing import List
import datetime
from zoneinfo import ZoneInfo

from app.database import get_db
from app.models.models import AutomationJob, User
from app.schemas.schemas import AutomationJobResponse
from app.security.auth import require_super_admin
from app.scheduler.scheduler import get_scheduler_status
from app.services.statement_service import StatementService
from app.config import settings
from app.runtime_config import get_monday_schedule_time

router = APIRouter(prefix="/automation", tags=["Automation Scheduler"])


def get_next_monday(
    reference: datetime.datetime,
    hour: int = settings.MONDAY_EXECUTION_HOUR,
    minute: int = settings.MONDAY_EXECUTION_MINUTE,
) -> datetime.datetime:
    """Return next Monday at execution time, correctly handles if today IS Monday."""
    days_ahead = 0 - reference.weekday()
    if days_ahead < 0:
        days_ahead += 7
    elif days_ahead == 0:
        exec_time = reference.replace(
            hour=hour,
            minute=minute,
            second=0, microsecond=0
        )
        if reference >= exec_time:
            days_ahead = 7
    return (reference + datetime.timedelta(days=days_ahead)).replace(
        hour=hour,
        minute=minute,
        second=0, microsecond=0
    )


@router.get("/status")
def get_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    scheduler_info = get_scheduler_status()
    freshness = StatementService.get_data_freshness(db)
    sched_hour, sched_minute = get_monday_schedule_time(db)
    ist_now = datetime.datetime.now(ZoneInfo(settings.TIMEZONE)).replace(tzinfo=None)
    next_monday = get_next_monday(ist_now, hour=sched_hour, minute=sched_minute)

    return {
        "scheduler": scheduler_info,
        "freshness": freshness,
        "next_monday_execution": next_monday.isoformat(),
        "monday_execution_time": f"{sched_hour:02d}:{sched_minute:02d}",
        "timezone": settings.TIMEZONE
    }


@router.post("/trigger-monday")
async def trigger_monday_statements(
    dry_run: bool = Query(False, description="Simulate execution without sending"),
    force: bool = Query(False, description="Bypass data staleness and idempotency safeguards"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    result = await StatementService.execute_weekly_statements(
        db=db,
        dry_run=dry_run,
        force=force,
        triggered_by_username=current_user.full_name
    )
    if not result["success"]:
        raise HTTPException(status_code=400, detail=result.get("message") or "Statement dispatch failed")
    return result


@router.get("/jobs", response_model=List[AutomationJobResponse])
def get_jobs(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    return db.query(AutomationJob).order_by(AutomationJob.scheduled_at.desc()).offset(skip).limit(limit).all()
