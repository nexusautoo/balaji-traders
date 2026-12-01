from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List
from decimal import Decimal
import datetime

from app.database import get_db
from app.models.models import BillingRecord, User, AuditLog
from app.schemas.schemas import BillingRecordResponse, BillingRecordUpdate
from app.security.auth import get_current_user, require_super_admin
from app.config import settings

router = APIRouter(prefix="/billing", tags=["Billing & Subscription"])

@router.get("/config")
def get_commercial_config(current_user: User = Depends(require_super_admin)):
    return {
        "client_name": "BALAJI TRADERS",
        "client_owner": "MUKESH KANODIA",
        "provider": "NEXUS SOLUTIONS",
        "developer_representative": "P. VISHRUTH",
        "setup_fee": settings.SETUP_FEE,
        "monthly_fee": settings.MONTHLY_FEE,
        "onsite_visit_rate": settings.ONSITE_VISIT_RATE,
        "included_monthly_visits": settings.INCLUDED_MONTHLY_VISITS,
        "monthly_onsite_support_amount": settings.ONSITE_VISIT_RATE * settings.INCLUDED_MONTHLY_VISITS,
        "included_promotional_campaigns": settings.INCLUDED_MONTHLY_CAMPAIGNS
    }

@router.get("", response_model=List[BillingRecordResponse])
def get_billing_records(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    return db.query(BillingRecord).order_by(BillingRecord.billing_cycle_month.desc()).all()

@router.put("/{billing_id}", response_model=BillingRecordResponse)
def update_billing_record(
    billing_id: int,
    req: BillingRecordUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    record = db.query(BillingRecord).filter(BillingRecord.id == billing_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Billing record not found")

    if req.paid_amount is not None:
        record.paid_amount = req.paid_amount
    if req.payment_status is not None:
        record.payment_status = req.payment_status
    if req.payment_date is not None:
        record.payment_date = req.payment_date
    if req.onsite_visits_count is not None:
        record.onsite_visits_count = req.onsite_visits_count
        record.onsite_visit_charges = Decimal(str(req.onsite_visits_count * settings.ONSITE_VISIT_RATE))
        record.total_amount = record.setup_fee + record.monthly_subscription + record.onsite_visit_charges + record.additional_campaign_charges + record.extra_usage_charges
    if req.notes is not None:
        record.notes = req.notes

    db.add(AuditLog(
        user_id=current_user.id,
        user_name=current_user.full_name,
        action="UPDATE_BILLING",
        entity_type="BillingRecord",
        entity_id=str(record.id),
        details={"status": record.payment_status, "paid": float(record.paid_amount)}
    ))

    db.commit()
    db.refresh(record)
    return record
