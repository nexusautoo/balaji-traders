import datetime
from decimal import Decimal
from typing import Dict, Any, List, Optional
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.models.models import (
    Campaign, Customer, WhatsAppMessage, MessageTemplate,
    AuditLog, SystemNotification, UserRole, User, CampaignGrant
)
from app.integrations.whatsapp_provider import (
    get_whatsapp_provider, dispatch_provider_batch, is_valid_phone, sanitize_template_param
)

class CampaignService:
    @staticmethod
    def get_monthly_campaign_usage(db: Session) -> Dict[str, Any]:
        now = datetime.datetime.utcnow()
        month_key = now.strftime("%Y-%m")
        start_of_month = datetime.datetime(now.year, now.month, 1)

        used_count = db.query(Campaign).filter(
            Campaign.created_at >= start_of_month,
            Campaign.status.in_(["APPROVED", "QUEUED", "SENDING", "COMPLETED", "PARTIAL"])
        ).count()

        # Sum any extra grants for this month
        grants = db.query(CampaignGrant).filter(
            CampaignGrant.billing_month == month_key
        ).order_by(CampaignGrant.created_at.desc()).all()
        extra_granted = sum(g.extra_campaigns for g in grants)

        allowed = settings.INCLUDED_MONTHLY_CAMPAIGNS + extra_granted
        remaining = max(0, allowed - used_count)
        return {
            "month": month_key,
            "used": used_count,
            "allowed": allowed,
            "base_allowed": settings.INCLUDED_MONTHLY_CAMPAIGNS,
            "extra_granted": extra_granted,
            "remaining": remaining,
            "can_create_free": remaining > 0,
            "grants": [
                {
                    "id": g.id,
                    "extra": g.extra_campaigns,
                    "amount_charged": float(g.amount_charged or 0),
                    "notes": g.notes,
                    "created_at": g.created_at.isoformat()
                }
                for g in grants
            ]
        }

    @classmethod
    def get_audience(
        cls,
        db: Session,
        audience_type: str,
        custom_ids: Optional[List[int]] = None
    ) -> List[Customer]:
        query = (
            db.query(Customer)
            .options(joinedload(Customer.invoices))
            .filter(
                Customer.status == "ACTIVE",
                Customer.opt_out == False,
                Customer.whatsapp_opt_in == True
            )
        )
        if audience_type == "CUSTOM" and custom_ids:
            return query.filter(Customer.id.in_(custom_ids)).all()
        
        all_customers = query.all()
        if audience_type == "ALL":
            return all_customers
        elif audience_type == "OUTSTANDING_ONLY":
            res = []
            for c in all_customers:
                out = sum([inv.outstanding_amount for inv in c.invoices if inv.status in ["PENDING", "PARTIALLY_PAID"]], Decimal("0"))
                if out > Decimal("0"):
                    res.append(c)
            return res
        elif audience_type == "ZERO_BALANCE_ONLY":
            res = []
            for c in all_customers:
                out = sum([inv.outstanding_amount for inv in c.invoices if inv.status in ["PENDING", "PARTIALLY_PAID"]], Decimal("0"))
                if out <= Decimal("0"):
                    res.append(c)
            return res
        return all_customers

    @classmethod
    async def dispatch_campaign(
        cls,
        db: Session,
        campaign_id: int,
        executed_by: User
    ) -> Dict[str, Any]:
        campaign = db.query(Campaign).filter(Campaign.id == campaign_id).first()
        if not campaign:
            return {"success": False, "message": "Campaign not found"}

        if campaign.status not in ["APPROVED", "DRAFT"]:
            return {"success": False, "message": f"Campaign cannot be sent in status '{campaign.status}'"}

        template = db.query(MessageTemplate).filter(MessageTemplate.id == campaign.template_id).first()
        if not template:
            return {"success": False, "message": "Message template not found"}

        recipients = cls.get_audience(db, campaign.audience_type)
        if not recipients:
            return {"success": False, "message": "No eligible recipients found for this audience."}

        campaign.status = "SENDING"
        campaign.target_count = len(recipients)
        db.commit()

        provider = get_whatsapp_provider(db)
        success_count = 0
        fail_count = 0
        now = datetime.datetime.utcnow()

        valid_recipients = []
        for cust in recipients:
            if not is_valid_phone(cust.normalized_phone):
                fail_count += 1
            else:
                valid_recipients.append(cust)

        chunk_size = 100
        for i in range(0, len(valid_recipients), chunk_size):
            chunk = valid_recipients[i:i + chunk_size]
            batch_records = []
            batch_payloads = []

            for cust in chunk:
                body_text = template.body_text.replace("{{customer_name}}", cust.customer_name)
                components = [
                    {
                        "type": "body",
                        "parameters": [{"type": "text", "text": sanitize_template_param(cust.customer_name)}]
                    }
                ]
                msg = WhatsAppMessage(
                    customer_id=cust.id,
                    phone_number=cust.normalized_phone,
                    message_type="PROMOTION",
                    template_id=template.id,
                    campaign_id=campaign.id,
                    content_preview=body_text,
                    status="SENDING",
                    scheduled_at=now,
                    sent_at=now
                )
                db.add(msg)
                batch_records.append(msg)
                batch_payloads.append({
                    "phone": cust.normalized_phone,
                    "template_name": template.template_name,
                    "language_code": template.language,
                    "components": components
                })

            db.flush()
            results = await dispatch_provider_batch(provider, batch_payloads, concurrency=10)

            for msg, send_res in zip(batch_records, results):
                if send_res["success"]:
                    msg.status = send_res["status"]
                    msg.whatsapp_message_id = send_res["message_id"]
                    msg.delivered_at = now if send_res["status"] == "SENT" else None
                    success_count += 1
                else:
                    msg.status = "FAILED"
                    msg.failure_reason = send_res.get("failure_reason", "Dispatch failed")
                    fail_count += 1

            db.commit()

        campaign.sent_count = success_count
        campaign.failed_count = fail_count
        campaign.delivered_count = success_count
        campaign.status = "COMPLETED" if fail_count == 0 else "PARTIAL"

        db.add(AuditLog(
            user_id=executed_by.id,
            user_name=executed_by.full_name,
            action="DISPATCH_CAMPAIGN",
            entity_type="Campaign",
            entity_id=str(campaign.id),
            details={"name": campaign.name, "sent": success_count, "failed": fail_count}
        ))

        db.add(SystemNotification(
            recipient_role="ALL",
            title=f"Campaign '{campaign.name}' Completed",
            message=f"{success_count} messages sent successfully, {fail_count} failed.",
            category="WHATSAPP",
            is_read=False
        ))

        db.commit()
        return {
            "success": True,
            "campaign_id": campaign.id,
            "target_count": len(recipients),
            "sent_count": success_count,
            "failed_count": fail_count
        }
