from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import User, UserRole
from app.security.auth import get_current_user, require_super_admin
from app.services.report_service import ReportService

router = APIRouter(prefix="/reports", tags=["Message Reports & Analytics"])


class CreditTopupRequest(BaseModel):
    amount_inr: float = Field(..., gt=0, description="Amount received from client in INR")
    note: Optional[str] = Field(default="", max_length=200)
    client_rate_per_msg: Optional[float] = Field(default=None, gt=0)
    meta_cost_per_msg: Optional[float] = Field(default=None, gt=0)


class CreditRatesRequest(BaseModel):
    client_rate_per_msg: float = Field(..., gt=0)
    meta_cost_per_msg: float = Field(..., gt=0)


@router.get("/dashboard-summary")
def get_dashboard_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return ReportService.get_dashboard_summary(db)


@router.get("/credits")
def get_message_credits(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    is_super_admin = current_user.role == UserRole.SUPER_ADMIN
    return ReportService.get_message_credits(db, is_super_admin=is_super_admin)


@router.post("/credits/topup")
def add_message_credit_topup(
    payload: CreditTopupRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    try:
        return ReportService.add_credit_topup(
            db=db,
            amount_inr=payload.amount_inr,
            note=payload.note,
            actor=current_user,
            client_rate_override=payload.client_rate_per_msg,
            meta_cost_override=payload.meta_cost_per_msg,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.put("/credits/rates")
def update_message_credit_rates(
    payload: CreditRatesRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    try:
        return ReportService.update_credit_rates(
            db=db,
            client_rate_per_msg=payload.client_rate_per_msg,
            meta_cost_per_msg=payload.meta_cost_per_msg,
            actor=current_user,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/credits/topup/{topup_id}")
def delete_message_credit_topup(
    topup_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    try:
        return ReportService.delete_credit_topup(db=db, topup_id=topup_id, actor=current_user)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get("/messages")
def get_message_reports(
    status_tab: str = Query("ALL"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    campaign_id: Optional[int] = Query(None),
    category_id: Optional[int] = Query(None),
    search: Optional[str] = Query(None),
    include_superseded: bool = Query(False),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=250),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        return ReportService.get_message_reports(
            db=db,
            status_tab=status_tab,
            date_from=date_from,
            date_to=date_to,
            campaign_id=campaign_id,
            category_id=category_id,
            search=search,
            include_superseded=include_superseded,
            page=page,
            page_size=page_size,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/messages/export")
def export_message_reports_excel(
    status_tab: str = Query("ALL"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    campaign_id: Optional[int] = Query(None),
    category_id: Optional[int] = Query(None),
    search: Optional[str] = Query(None),
    include_superseded: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        xlsx_bytes, filename = ReportService.export_message_reports_xlsx(
            db=db,
            status_tab=status_tab,
            date_from=date_from,
            date_to=date_to,
            campaign_id=campaign_id,
            category_id=category_id,
            search=search,
            include_superseded=include_superseded,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
        },
    )