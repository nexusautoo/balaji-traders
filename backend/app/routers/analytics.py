from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func
from decimal import Decimal
import datetime
from zoneinfo import ZoneInfo

from app.database import get_db
from app.models.models import (
    Customer, Invoice, WhatsAppMessage, Campaign, AutomationJob,
    TallyImport, FestivalGreeting, User
)
from app.schemas.schemas import AdminAnalyticsResponse, OwnerAnalyticsResponse
from app.security.auth import get_current_user, require_super_admin
from app.services.statement_service import StatementService
from app.services.campaign_service import CampaignService
from app.scheduler.scheduler import scheduler
from app.routers.automation import get_next_monday
from app.config import settings
from app.runtime_config import get_monday_schedule_time, get_effective_whatsapp_config

router = APIRouter(prefix="/analytics", tags=["Analytics & Reporting"])


@router.get("/admin", response_model=AdminAnalyticsResponse)
def get_admin_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    now = datetime.datetime.utcnow()
    local_now = datetime.datetime.now(ZoneInfo(settings.TIMEZONE)).replace(tzinfo=None)
    start_of_month = datetime.datetime(now.year, now.month, 1)

    total_customers = db.query(Customer).count()
    active_customers = db.query(Customer).filter(Customer.status == "ACTIVE").count()

    unpaid_rows = db.query(Invoice.customer_id, Invoice.outstanding_amount).filter(
        Invoice.status.in_(["PENDING", "PARTIALLY_PAID"]),
        Invoice.outstanding_amount > Decimal("0.00")
    ).all()

    cust_out_map = {}
    for cust_id, out_amt in unpaid_rows:
        cust_out_map[cust_id] = cust_out_map.get(cust_id, Decimal("0.00")) + out_amt

    customers_with_out_count = len(cust_out_map)
    total_outstanding = sum(cust_out_map.values(), Decimal("0.00"))
    total_invoices_count = db.query(Invoice).count()

    freshness = StatementService.get_data_freshness(db)
    sched_hour, sched_minute = get_monday_schedule_time(db)
    next_monday = get_next_monday(local_now, hour=sched_hour, minute=sched_minute)
    effective_provider = get_effective_whatsapp_config(db)["effective_provider"]

    # Messages this month (SQL counts instead of pulling rows)
    sent_count = db.query(WhatsAppMessage).filter(WhatsAppMessage.created_at >= start_of_month).count()
    deliv_count = db.query(WhatsAppMessage).filter(
        WhatsAppMessage.created_at >= start_of_month,
        WhatsAppMessage.status.in_(["DELIVERED", "READ", "SENT"])
    ).count()
    fail_count = db.query(WhatsAppMessage).filter(
        WhatsAppMessage.created_at >= start_of_month,
        WhatsAppMessage.status == "FAILED"
    ).count()
    deliv_rate = round((deliv_count / sent_count * 100), 1) if sent_count > 0 else 0.0

    campaign_usage = CampaignService.get_monthly_campaign_usage(db)

    pending_jobs = db.query(AutomationJob).filter(AutomationJob.status.in_(["PENDING", "RUNNING"])).count()
    failed_jobs = db.query(AutomationJob).filter(AutomationJob.status == "FAILED").count()

    # 7-day message volume
    seven_days_ago = datetime.datetime.combine((now - datetime.timedelta(days=6)).date(), datetime.time.min)
    recent_msgs = db.query(WhatsAppMessage.created_at, WhatsAppMessage.status).filter(
        WhatsAppMessage.created_at >= seven_days_ago
    ).all()
    day_buckets = {}
    for i in range(6, -1, -1):
        d = (now - datetime.timedelta(days=i)).date()
        day_buckets[d] = {"date": d.strftime("%d %b"), "sent": 0, "delivered": 0}
    for created_at, msg_status in recent_msgs:
        if created_at:
            d = created_at.date()
            if d in day_buckets:
                day_buckets[d]["sent"] += 1
                if msg_status in ["DELIVERED", "READ", "SENT"]:
                    day_buckets[d]["delivered"] += 1
    monthly_volume = list(day_buckets.values())

    # Outstanding distribution
    b_0_10k = b_10k_50k = b_50k_100k = b_100k_plus = 0
    for amt in cust_out_map.values():
        if amt <= Decimal("10000"):
            b_0_10k += 1
        elif amt <= Decimal("50000"):
            b_10k_50k += 1
        elif amt <= Decimal("100000"):
            b_50k_100k += 1
        else:
            b_100k_plus += 1

    dist = [
        {"range": "\u20b90 - \u20b910,000", "count": b_0_10k},
        {"range": "\u20b910,001 - \u20b950,000", "count": b_10k_50k},
        {"range": "\u20b950,001 - \u20b91,00,000", "count": b_50k_100k},
        {"range": "Above \u20b91,00,000", "count": b_100k_plus}
    ]

    return AdminAnalyticsResponse(
        total_customers=total_customers,
        active_customers=active_customers,
        customers_with_outstanding=customers_with_out_count,
        total_outstanding_amount=total_outstanding,
        total_invoices=total_invoices_count,
        last_tally_import_date=freshness["last_import_date"],
        is_data_stale=freshness["is_stale"],
        data_freshness_days=freshness["days_since_import"],
        next_monday_execution=next_monday,
        messages_sent_this_month=sent_count,
        messages_delivered_this_month=deliv_count,
        messages_failed_this_month=fail_count,
        delivery_rate_percent=deliv_rate,
        campaigns_used_this_month=campaign_usage["used"],
        campaigns_allowed_this_month=campaign_usage["allowed"],
        campaigns_remaining_this_month=campaign_usage["remaining"],
        whatsapp_provider_status="MOCK_SIMULATION" if effective_provider == "mock" else "META_CLOUD_API",
        scheduler_status="ACTIVE" if scheduler.running else "STOPPED",
        pending_jobs_count=pending_jobs,
        failed_jobs_count=failed_jobs,
        monthly_message_volume=monthly_volume,
        outstanding_distribution=dist
    )


@router.get("/owner", response_model=OwnerAnalyticsResponse)
def get_owner_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    now = datetime.datetime.utcnow()
    local_now = datetime.datetime.now(ZoneInfo(settings.TIMEZONE)).replace(tzinfo=None)
    start_of_month = datetime.datetime(now.year, now.month, 1)

    total_customers = db.query(Customer).filter(Customer.status == "ACTIVE").count()

    unpaid_rows = db.query(Invoice.customer_id, Invoice.outstanding_amount).filter(
        Invoice.status.in_(["PENDING", "PARTIALLY_PAID"]),
        Invoice.outstanding_amount > Decimal("0.00")
    ).all()

    cust_ids_with_out = set(cust_id for cust_id, _ in unpaid_rows)
    total_outstanding = sum((amt for _, amt in unpaid_rows), Decimal("0.00"))

    freshness = StatementService.get_data_freshness(db)
    sched_hour, sched_minute = get_monday_schedule_time(db)
    next_monday = get_next_monday(local_now, hour=sched_hour, minute=sched_minute)

    sent_count = db.query(WhatsAppMessage).filter(WhatsAppMessage.created_at >= start_of_month).count()
    deliv_count = db.query(WhatsAppMessage).filter(
        WhatsAppMessage.created_at >= start_of_month,
        WhatsAppMessage.status.in_(["DELIVERED", "READ", "SENT"])
    ).count()
    fail_count = db.query(WhatsAppMessage).filter(
        WhatsAppMessage.created_at >= start_of_month,
        WhatsAppMessage.status == "FAILED"
    ).count()

    campaign_usage = CampaignService.get_monthly_campaign_usage(db)
    upcoming_greetings = db.query(FestivalGreeting).filter(FestivalGreeting.status == "SCHEDULED").count()

    recent_msgs = (
        db.query(WhatsAppMessage)
        .options(joinedload(WhatsAppMessage.customer))
        .filter(WhatsAppMessage.message_type == "STATEMENT")
        .order_by(WhatsAppMessage.created_at.desc())
        .limit(5)
        .all()
    )

    recent_statements = [
        {
            "id": m.id,
            "customer_name": m.customer.customer_name if m.customer else "Unknown",
            "phone": m.phone_number,
            "status": m.status,
            "sent_at": m.sent_at.strftime("%d-%b-%Y %I:%M %p") if m.sent_at else "Pending"
        } for m in recent_msgs
    ]

    return OwnerAnalyticsResponse(
        total_customers=total_customers,
        total_outstanding_amount=total_outstanding,
        pending_customers_count=len(cust_ids_with_out),
        pending_invoices_count=len(unpaid_rows),
        last_tally_import_date=freshness["last_import_date"],
        is_data_stale=freshness["is_stale"],
        next_monday_execution=next_monday,
        messages_sent_this_month=sent_count,
        messages_delivered_this_month=deliv_count,
        messages_failed_this_month=fail_count,
        campaigns_used_this_month=campaign_usage["used"],
        campaigns_allowed_this_month=campaign_usage["allowed"],
        campaigns_remaining_this_month=campaign_usage["remaining"],
        upcoming_greetings_count=upcoming_greetings,
        recent_statements=recent_statements
    )
