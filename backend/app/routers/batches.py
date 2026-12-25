import os
from typing import Optional
from fastapi import APIRouter, Depends, Form, HTTPException, UploadFile, File
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import User
from app.schemas.schemas import (
    BatchRecipientsResponse,
    SwapOverflowRequest,
    UpdateCustomerContactRequest,
)
from app.security.auth import get_current_user, require_super_admin
from app.services.batch_service import BatchService

router = APIRouter(prefix="/batches", tags=["Weekday Customer Batches"])

MAX_IMPORT_BYTES = 20 * 1024 * 1024  # 20 MB guard for Excel/CSV customer imports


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


@router.post("/swap-unassigned")
def swap_overflow_customer(
    req: SwapOverflowRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    try:
        return BatchService.swap_overflow_customer(
            db, req.target_customer_id, req.overflow_customer_id, actor=current_user
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.patch("/customers/{customer_id}")
def update_customer_contact(
    customer_id: int,
    req: UpdateCustomerContactRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    try:
        return BatchService.update_customer_contact(
            db, customer_id, mobile=req.mobile, opt_out=req.opt_out, actor=current_user
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/import")
async def import_customers_to_batches(
    file: UploadFile = File(...),
    category_ids: Optional[str] = Form(None),
    assign_to_weekday_batches: bool = Form(True),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    filename = os.path.basename((file.filename or "customers.xlsx").strip())
    if not filename.lower().endswith((".xlsx", ".xls", ".csv")):
        raise HTTPException(status_code=400, detail="Only .xlsx, .xls, and .csv files are supported.")

    parsed_cat_ids = []
    if category_ids:
        for tok in category_ids.split(","):
            tok = tok.strip()
            if tok.isdigit():
                parsed_cat_ids.append(int(tok))

    chunks = []
    total_read = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total_read += len(chunk)
        if total_read > MAX_IMPORT_BYTES:
            raise HTTPException(status_code=400, detail="Customer import file exceeds 20 MB limit.")
        chunks.append(chunk)
    file_bytes = b"".join(chunks)
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded customer file is empty.")

    try:
        return BatchService.import_customers_file(
            db,
            file_bytes,
            filename,
            imported_by=current_user,
            default_category_ids=parsed_cat_ids or None,
            assign_to_weekday_batches=assign_to_weekday_batches,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Failed to parse customer file. Please verify it is a valid Excel (.xlsx/.xls) or CSV file.",
        )
