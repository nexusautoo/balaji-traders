import io
from typing import Optional
import openpyxl
from openpyxl.styles import Font, PatternFill
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import User
from app.schemas.schemas import (
    BulkAssignCategoriesRequest,
    CustomerCreateRequest,
    CustomerUpdateRequest,
)
from app.security.auth import get_current_user
from app.services.category_customer_service import (
    CategoryCustomerService,
    DuplicatePhoneError,
)

router = APIRouter(prefix="/customers", tags=["Customers CRM"])


@router.get("/import-template.xlsx")
def download_customer_import_template(
    current_user: User = Depends(get_current_user),
):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Customers Import"
    headers = ["Customer Name", "Phone Number", "Category", "Business Name", "City", "Notes"]
    ws.append(headers)
    fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
    font = Font(bold=True, color="FFFFFF")
    for idx in range(1, len(headers) + 1):
        c = ws.cell(row=1, column=idx)
        c.fill = fill
        c.font = font

    samples = [
        ["Sri Lakshmi Photo Studio", "9876543210", "Fujifilm Processing Chemicals, Regular Customers", "Sri Lakshmi Digital", "Hyderabad", "Monthly buyer"],
        ["Sai Color Lab", "919848011223", "Digital Color Paper, Wholesale Customers", "Sai Color Lab", "Secunderabad", "Bulk order partner"],
    ]
    for r_i, row in enumerate(samples, start=2):
        for c_i, val in enumerate(row, start=1):
            cell = ws.cell(row=r_i, column=c_i, value=val)
            if c_i == 2:
                cell.number_format = "@"
                cell.data_type = "s"

    for col_letter, width in [("A", 28), ("B", 18), ("C", 45), ("D", 24), ("E", 18), ("F", 28)]:
        ws.column_dimensions[col_letter].width = width

    buf = io.BytesIO()
    wb.save(buf)
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Balaji_Customer_Import_Template.xlsx"'},
    )


@router.get("")
def list_customers(
    search: Optional[str] = Query(None),
    category_id: Optional[str] = Query(None),
    batch_day: Optional[str] = Query(None),
    opt_in: Optional[str] = Query(None),
    added_by_balaji: Optional[bool] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return CategoryCustomerService.list_customers(
        db=db,
        search=search,
        category_filter=category_id,
        batch_day=batch_day,
        opt_in=opt_in,
        added_by_balaji=added_by_balaji,
        page=page,
        page_size=page_size,
    )


@router.post("", status_code=status.HTTP_201_CREATED)
def create_customer(
    req: CustomerCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return CategoryCustomerService.create_customer(
            db=db,
            customer_name=req.customer_name,
            mobile=req.mobile,
            user=current_user,
            business_name=req.business_name,
            city=req.city,
            notes=req.notes,
            category_ids=req.category_ids,
            marketing_opt_in=req.marketing_opt_in,
            opt_in_source=req.opt_in_source,
        )
    except DuplicatePhoneError as dup_err:
        raise HTTPException(
            status_code=409,
            detail={
                "message": str(dup_err),
                "existing_customer_id": dup_err.existing_customer_id,
                "existing_customer_name": dup_err.existing_customer_name,
            },
        )
    except ValueError as val_err:
        raise HTTPException(status_code=400, detail=str(val_err))


@router.put("/{customer_id}")
@router.patch("/{customer_id}")
def update_customer(
    customer_id: int,
    req: CustomerUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return CategoryCustomerService.update_customer(
            db=db,
            customer_id=customer_id,
            user=current_user,
            customer_name=req.customer_name,
            mobile=req.mobile,
            business_name=req.business_name,
            city=req.city,
            notes=req.notes,
            category_ids=req.category_ids,
            marketing_opt_in=req.marketing_opt_in,
            opt_in_source=req.opt_in_source,
        )
    except DuplicatePhoneError as dup_err:
        raise HTTPException(
            status_code=409,
            detail={
                "message": str(dup_err),
                "existing_customer_id": dup_err.existing_customer_id,
                "existing_customer_name": dup_err.existing_customer_name,
            },
        )
    except ValueError as val_err:
        code = 404 if "not found" in str(val_err).lower() else 400
        raise HTTPException(status_code=code, detail=str(val_err))


@router.delete("/{customer_id}")
def delete_customer(
    customer_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return CategoryCustomerService.delete_customer(
            db=db,
            customer_id=customer_id,
            user=current_user,
        )
    except ValueError as val_err:
        raise HTTPException(status_code=404, detail=str(val_err))


@router.post("/bulk-assign-categories")
def bulk_assign_categories(
    req: BulkAssignCategoriesRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return CategoryCustomerService.bulk_assign_categories(
            db=db,
            category_ids=req.category_ids,
            mode=req.mode,
            user=current_user,
            customer_ids=req.customer_ids,
            batch_day=req.batch_day,
            uncategorized_only=req.uncategorized_only,
        )
    except ValueError as val_err:
        raise HTTPException(status_code=400, detail=str(val_err))
