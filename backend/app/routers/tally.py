import os
import shutil
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from typing import List, Dict, Any

from app.config import settings
from app.database import get_db, backup_sqlite_database
from app.models.models import TallyImport, User
from app.schemas.schemas import (
    TallyImportPreviewResponse, TallyImportConfirmRequest, TallyImportResponse
)
from app.security.auth import get_current_user, require_super_admin
from app.services.tally_service import TallyService

router = APIRouter(prefix="/tally", tags=["Tally Integration"])

os.makedirs(settings.UPLOAD_DIR, exist_ok=True)

def _cleanup_old_uploads(keep_filename: str | None = None):
    """Remove old Tally Excel/CSV files from UPLOAD_DIR so stale sheets never accumulate."""
    if not os.path.isdir(settings.UPLOAD_DIR):
        return
    for entry in os.listdir(settings.UPLOAD_DIR):
        if keep_filename and entry == keep_filename:
            continue
        full_path = os.path.join(settings.UPLOAD_DIR, entry)
        if os.path.isfile(full_path):
            try:
                os.remove(full_path)
            except OSError:
                pass


@router.post("/preview", response_model=TallyImportPreviewResponse)
async def preview_tally_file(
    file: UploadFile = File(...),
    current_user: User = Depends(require_super_admin)
):
    filename = os.path.basename(file.filename or "upload.csv")
    ext = os.path.splitext(filename)[1].lower()
    if ext not in [".xlsx", ".xls", ".csv"]:
        raise HTTPException(status_code=400, detail="Only .xlsx, .xls, and .csv files are supported.")

    # Delete any stale previous Excel/CSV uploads before saving the new one
    _cleanup_old_uploads(keep_filename=filename)

    file_path = os.path.join(settings.UPLOAD_DIR, filename)
    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    try:
        preview = TallyService.get_preview(file_path, filename)
        return preview
    except Exception as e:
        _cleanup_old_uploads(keep_filename=None)
        raise HTTPException(status_code=400, detail=f"Failed to preview file: {str(e)}")

@router.post("/confirm", response_model=TallyImportResponse)
def confirm_tally_import(
    req: TallyImportConfirmRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    safe_filename = os.path.basename(req.filename)
    file_path = os.path.join(settings.UPLOAD_DIR, safe_filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Uploaded file not found. Please upload again.")

    try:
        # Take a quick safety backup before replacing pending balances on live SQLite
        if req.is_full_snapshot:
            backup_sqlite_database()
        result = TallyService.process_import(
            db=db,
            file_path=file_path,
            filename=safe_filename,
            worksheet_name=req.worksheet_name,
            column_mapping=req.column_mapping,
            imported_by_id=current_user.id,
            is_full_snapshot=req.is_full_snapshot
        )
        # Clean up uploaded Excel files once processed into the database
        _cleanup_old_uploads(keep_filename=None)
        return result
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Import failed: {str(e)}")

@router.get("/history", response_model=List[TallyImportResponse])
def get_import_history(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    return db.query(TallyImport).order_by(TallyImport.created_at.desc()).limit(50).all()
