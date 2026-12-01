from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, joinedload
from typing import List
from decimal import Decimal
import datetime

from app.config import settings
from app.database import get_db
from app.models.models import Campaign, User, UserRole, MessageTemplate, CampaignGrant, AuditLog, SystemNotification, BillingRecord
from app.schemas.schemas import CampaignCreate, CampaignResponse
from app.security.auth import get_current_user, require_super_admin
from app.services.campaign_service import CampaignService

router = APIRouter(prefix="/campaigns", tags=["Promotional Campaigns"])


class CampaignGrantPayload(BaseModel):
    extra_campaigns: int = Field(1, ge=1, le=50)
    amount_charged: float = Field(0.0, ge=0.0)
    notes: str = ""


@router.get("/usage")
def get_campaign_usage(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    return CampaignService.get_monthly_campaign_usage(db)


@router.get("", response_model=List[CampaignResponse])
def get_campaigns(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    campaigns = (
        db.query(Campaign)
        .options(joinedload(Campaign.template), joinedload(Campaign.creator))
        .order_by(Campaign.created_at.desc())
        .all()
    )
    return [
        CampaignResponse(
            id=c.id,
            name=c.name,
            description=c.description,
            template_id=c.template_id,
            template_name=c.template.template_name if c.template else None,
            audience_type=c.audience_type,
            target_count=c.target_count,
            sent_count=c.sent_count,
            delivered_count=c.delivered_count,
            failed_count=c.failed_count,
            status=c.status,
            created_by_id=c.created_by_id,
            creator_name=c.creator.full_name if c.creator else None,
            approved_by_id=c.approved_by_id,
            created_at=c.created_at
        ) for c in campaigns
    ]


@router.post("", response_model=CampaignResponse)
def create_campaign(
    req: CampaignCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    template = db.query(MessageTemplate).filter(MessageTemplate.id == req.template_id).first()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")

    usage = CampaignService.get_monthly_campaign_usage(db)

    if not usage["can_create_free"] and current_user.role != UserRole.SUPER_ADMIN:
        raise HTTPException(
            status_code=403,
            detail=(
                f"Monthly campaign limit reached ({usage['used']}/{usage['allowed']} used). "
                "Please call Nexus Solutions and complete payment to unlock an extra campaign slot."
            )
        )

    status = "APPROVED" if (usage["can_create_free"] or current_user.role == UserRole.SUPER_ADMIN) else "PENDING_APPROVAL"

    audience = CampaignService.get_audience(db, req.audience_type, req.custom_customer_ids)
    target_count = len(audience)

    campaign = Campaign(
        name=req.name,
        description=req.description,
        template_id=req.template_id,
        audience_type=req.audience_type,
        target_count=target_count,
        status=status,
        created_by_id=current_user.id,
        approved_by_id=current_user.id if status == "APPROVED" else None
    )
    db.add(campaign)
    db.commit()
    db.refresh(campaign)

    return CampaignResponse(
        id=campaign.id,
        name=campaign.name,
        description=campaign.description,
        template_id=campaign.template_id,
        template_name=template.template_name,
        audience_type=campaign.audience_type,
        target_count=campaign.target_count,
        sent_count=0,
        delivered_count=0,
        failed_count=0,
        status=campaign.status,
        created_by_id=campaign.created_by_id,
        creator_name=current_user.full_name,
        approved_by_id=campaign.approved_by_id,
        created_at=campaign.created_at
    )


@router.post("/{campaign_id}/approve")
def approve_campaign(
    campaign_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    campaign = db.query(Campaign).filter(Campaign.id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    campaign.status = "APPROVED"
    campaign.approved_by_id = current_user.id
    db.commit()
    return {"message": "Campaign approved successfully"}


@router.post("/{campaign_id}/dispatch")
async def dispatch_campaign(
    campaign_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    result = await CampaignService.dispatch_campaign(db, campaign_id, current_user)
    if not result["success"]:
        raise HTTPException(status_code=400, detail=result.get("message"))
    return result


# ─── Super Admin: Grant Extra Campaign Slots ───────────────────────────────────

@router.post("/grant", summary="Grant extra campaign slots (Super Admin only)")
def grant_extra_campaigns(
    req: CampaignGrantPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    """
    Called by Nexus admin after the client pays for additional campaigns
    beyond the included 2/month. Creates a CampaignGrant record and
    logs additional charges against this month's billing record.
    """
    now = datetime.datetime.utcnow()
    month_key = now.strftime("%Y-%m")

    grant = CampaignGrant(
        billing_month=month_key,
        extra_campaigns=req.extra_campaigns,
        amount_charged=Decimal(str(req.amount_charged)),
        notes=req.notes.strip() or f"Granted {req.extra_campaigns} extra campaign(s) for {month_key}",
        granted_by_id=current_user.id
    )
    db.add(grant)

    # Track count and charge on this month's billing record (create cycle record if needed)
    billing = db.query(BillingRecord).filter(
        BillingRecord.billing_cycle_month == month_key
    ).first()
    if not billing:
        has_any_prior = db.query(BillingRecord.id).first() is not None
        setup_fee = Decimal("0.00") if has_any_prior else Decimal(str(settings.SETUP_FEE))
        monthly_sub = Decimal(str(settings.MONTHLY_FEE))
        visit_charges = Decimal(str(settings.ONSITE_VISIT_RATE * settings.INCLUDED_MONTHLY_VISITS))
        billing = BillingRecord(
            billing_cycle_month=month_key,
            setup_fee=setup_fee,
            monthly_subscription=monthly_sub,
            onsite_visits_count=settings.INCLUDED_MONTHLY_VISITS,
            onsite_visit_charges=visit_charges,
            additional_campaigns_count=0,
            additional_campaign_charges=Decimal("0.00"),
            extra_usage_charges=Decimal("0.00"),
            total_amount=setup_fee + monthly_sub + visit_charges,
            paid_amount=Decimal("0.00"),
            payment_status="UNPAID",
            notes=f"Auto-generated billing cycle for {month_key}"
        )
        db.add(billing)
        db.flush()

    billing.additional_campaigns_count = (billing.additional_campaigns_count or 0) + req.extra_campaigns
    billing.additional_campaign_charges = Decimal(str(billing.additional_campaign_charges or 0)) + Decimal(str(req.amount_charged))
    billing.total_amount = (
        Decimal(str(billing.setup_fee or 0))
        + Decimal(str(billing.monthly_subscription or 0))
        + Decimal(str(billing.onsite_visit_charges or 0))
        + billing.additional_campaign_charges
        + Decimal(str(billing.extra_usage_charges or 0))
    )

    db.add(AuditLog(
        user_id=current_user.id,
        user_name=current_user.full_name,
        action="GRANT_EXTRA_CAMPAIGNS",
        entity_type="CampaignGrant",
        entity_id=month_key,
        details={
            "extra_campaigns": req.extra_campaigns,
            "amount_charged": req.amount_charged,
            "notes": grant.notes,
            "month": month_key
        }
    ))

    db.add(SystemNotification(
        recipient_role="ALL",
        title=f"{req.extra_campaigns} Extra Campaign Slot(s) Unlocked",
        message=(
            f"Nexus Admin granted {req.extra_campaigns} additional promotional campaign(s) for {month_key}."
            + (f" Amount: ₹{req.amount_charged:,.0f}." if req.amount_charged > 0 else "")
        ),
        category="BILLING",
        is_read=False
    ))

    db.commit()

    usage = CampaignService.get_monthly_campaign_usage(db)
    return {
        "success": True,
        "message": f"Granted {req.extra_campaigns} extra campaign slot(s) for {month_key}.",
        "usage": usage
    }
