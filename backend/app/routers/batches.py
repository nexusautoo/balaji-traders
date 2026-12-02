from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import User
from app.schemas.schemas import BatchRecipientsResponse
from app.security.auth import get_current_user, require_super_admin
from app.services.batch_service import BatchService

router = APIRouter(prefix="/batches", tags=["Weekday Customer Batches"])


@router.get("")
def get_batches_overview(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return BatchService.get_batches_overview(db)


@router.get("/{batch_day}/recipients", response_model=BatchRecipientsResponse)
def get_batch_recipients(
    batch_day: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return BatchService.get_batch_recipients(db, batch_day)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/import")
async def import_customers_to_batches(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    filename = file.filename or "customers.xlsx"
    if not filename.lower().endswith((".xlsx", ".xls", ".csv")):
        raise HTTPException(status_code=400, detail="Only .xlsx, .xls, and .csv files are supported.")
    file_bytes = await file.read()
    try:
        return BatchService.import_customers_file(db, file_bytes, filename, imported_by=current_user)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
