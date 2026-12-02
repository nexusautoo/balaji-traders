from pathlib import Path
from fastapi import APIRouter, Depends, Body
from sqlalchemy.orm import Session
from typing import Dict

from app.config import settings
from app.database import get_db, backup_sqlite_database
from app.models.models import SystemSetting, User, AuditLog
from app.runtime_config import (
    check_whatsapp_readiness,
    get_effective_whatsapp_config,
    is_meta_app_secret_configured,
    is_meta_token_configured,
)
from app.security.auth import require_super_admin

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
    return res


@router.get("/diagnostics")
def get_runtime_diagnostics(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    cfg = get_effective_whatsapp_config(db)
    readiness_text = check_whatsapp_readiness(db, has_image=False)
    readiness_image = check_whatsapp_readiness(db, has_image=True)
    frontend_dist = (Path(__file__).resolve().parents[3] / "frontend" / "dist" / "index.html").is_file()
    return {
        "requested_provider": cfg["requested_provider"],
        "effective_provider": cfg["effective_provider"],
        "meta_token_configured": is_meta_token_configured(),
        "meta_app_secret_configured": is_meta_app_secret_configured(),
        "frontend_bundled": frontend_dist,
        "database_backend": "sqlite" if settings.DATABASE_URL.startswith("sqlite") else "postgresql",
        "text_template_approved": readiness_text["text_template_approved"],
        "image_template_approved": readiness_image["image_template_approved"],
    }


@router.post("/backup")
def create_manual_backup(
    current_user: User = Depends(require_super_admin)
):
    path = backup_sqlite_database(keep_last=14)
    if not path:
        return {"success": False, "message": "Local backup applies to file-based SQLite databases only."}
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
            s.value = str(v)
        else:
            db.add(SystemSetting(key=k, value=str(v), description=f"Setting {k}"))

    db.add(AuditLog(
        user_id=current_user.id,
        user_name=current_user.full_name,
        action="UPDATE_SETTINGS",
        entity_type="SystemSetting",
        details=updates
    ))
    db.commit()
    return {"message": "Settings updated successfully"}
