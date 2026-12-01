from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Body
from sqlalchemy.orm import Session
from typing import Dict, Any, List

from app.config import settings
from app.database import get_db, backup_sqlite_database
from app.models.models import SystemSetting, User, AuditLog
from app.runtime_config import (
    get_effective_whatsapp_config,
    get_monday_schedule_time,
    is_meta_app_secret_configured,
    is_meta_token_configured,
    is_monday_catchup_enabled,
    parse_hhmm,
)
from app.scheduler.scheduler import reschedule_monday_job, scheduler
from app.security.auth import require_super_admin, get_current_user

router = APIRouter(prefix="/settings", tags=["System Settings"])

@router.get("")
def get_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    settings_records = db.query(SystemSetting).all()
    res = {}
    for s in settings_records:
        res[s.key] = s.value
    res.setdefault("monday_catchup_enabled", "true")
    return res

@router.get("/diagnostics")
def get_runtime_diagnostics(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    cfg = get_effective_whatsapp_config(db)
    sched_hour, sched_minute = get_monday_schedule_time(db)
    frontend_dist = (Path(__file__).resolve().parents[3] / "frontend" / "dist" / "index.html").is_file()
    return {
        "requested_provider": cfg["requested_provider"],
        "effective_provider": cfg["effective_provider"],
        "meta_token_configured": is_meta_token_configured(),
        "meta_app_secret_configured": is_meta_app_secret_configured(),
        "frontend_bundled": frontend_dist,
        "scheduler_running": scheduler.running,
        "monday_catchup_enabled": is_monday_catchup_enabled(db),
        "monday_execution_time": f"{sched_hour:02d}:{sched_minute:02d}",
        "database_backend": "sqlite" if settings.DATABASE_URL.startswith("sqlite") else "postgresql",
    }

@router.post("/backup")
def create_manual_backup(
    current_user: User = Depends(require_super_admin)
):
    path = backup_sqlite_database(keep_last=14)
    if not path:
        return {"success": False, "message": "Automatic local backup applies to file-based SQLite databases only."}
    return {"success": True, "backup_path": path, "message": "Database backup created safely."}

@router.put("")
def update_settings(
    updates: Dict[str, str] = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    for k, v in updates.items():
        s = db.query(SystemSetting).filter(SystemSetting.key == k).first()
        if s:
            s.value = v
        else:
            db.add(SystemSetting(key=k, value=v, description=f"Setting {k}"))

    if "monday_execution_time" in updates:
        hour, minute = parse_hhmm(
            updates["monday_execution_time"],
            settings.MONDAY_EXECUTION_HOUR,
            settings.MONDAY_EXECUTION_MINUTE,
        )
        reschedule_monday_job(hour, minute)

    db.add(AuditLog(
        user_id=current_user.id,
        user_name=current_user.full_name,
        action="UPDATE_SETTINGS",
        entity_type="SystemSetting",
        details=updates
    ))
    db.commit()
    return {"message": "Settings updated successfully"}
