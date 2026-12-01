import datetime
from zoneinfo import ZoneInfo
from decimal import Decimal
from typing import Dict, Any, List, Optional
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func

from app.config import settings
from app.runtime_config import get_staleness_threshold_days
from app.models.models import (
    Customer, Invoice, WhatsAppMessage, MessageTemplate, AutomationJob,
    TallyImport, AuditLog, SystemNotification
)
from app.integrations.whatsapp_provider import (
    get_whatsapp_provider, dispatch_provider_batch, sanitize_template_param
)

class StatementService:
    @staticmethod
    def get_data_freshness(db: Session) -> Dict[str, Any]:
        last_import = db.query(TallyImport).filter(
            TallyImport.status.in_(["SUCCESS", "PARTIAL"])
        ).order_by(TallyImport.created_at.desc()).first()

        now = datetime.datetime.utcnow()
        if not last_import:
            return {
                "last_import_date": None,
                "days_since_import": 999,
                "is_stale": True,
                "status_message": "No Tally accounting data has ever been imported. Data is stale."
            }

        days = (now - last_import.created_at).days
        threshold_days = get_staleness_threshold_days(db)
        is_stale = days > threshold_days
        return {
            "last_import_date": last_import.created_at,
            "days_since_import": days,
            "is_stale": is_stale,
            "status_message": "Accounting data is up to date." if not is_stale else f"Data is stale ({days} days since last import)."
        }

    @staticmethod
    def calculate_customer_outstanding(customer: Customer) -> Dict[str, Any]:
        unpaid_invoices = [
            inv for inv in customer.invoices
            if inv.status in ["PENDING", "PARTIALLY_PAID"] and inv.outstanding_amount > Decimal("0.00")
        ]
        total_outstanding = sum([inv.outstanding_amount for inv in unpaid_invoices], Decimal("0.00"))

        breakdown_lines = []
        for inv in unpaid_invoices[:5]:
            date_str = inv.invoice_date.strftime("%d-%b-%Y") if inv.invoice_date else "N/A"
            breakdown_lines.append(f"\u2022 Inv#{inv.invoice_number} ({date_str}): \u20b9{inv.outstanding_amount:,.2f}")

        if len(unpaid_invoices) > 5:
            remaining = len(unpaid_invoices) - 5
            breakdown_lines.append(f"\u2022 ... and {remaining} more pending invoice(s)")

        invoice_details_text = "\n".join(breakdown_lines) if breakdown_lines else "No pending itemized vouchers"
        # Single-line version for Meta Cloud API parameter rules (no newlines/tabs allowed in template params)
        invoice_details_api = " | ".join(line.lstrip("\u2022 ").strip() for line in breakdown_lines) if breakdown_lines else "No pending itemized vouchers"

        return {
            "total_outstanding": total_outstanding,
            "invoice_count": len(unpaid_invoices),
            "invoice_details": invoice_details_text,
            "invoice_details_api": sanitize_template_param(invoice_details_api),
            "unpaid_invoices": unpaid_invoices
        }

    @classmethod
    async def execute_weekly_statements(
        cls,
        db: Session,
        dry_run: bool = False,
        force: bool = False,
        triggered_by_username: str = "Automated Scheduler"
    ) -> Dict[str, Any]:
        now = datetime.datetime.utcnow()
        freshness = cls.get_data_freshness(db)

        # Safeguard 1: Data Freshness
        if freshness["is_stale"] and not force and not dry_run:
            msg = (
                f"Automated statement run aborted: Tally data is stale ({freshness['days_since_import']} days old). "
                f"Please upload latest Tally export or run with force=True."
            )
            db.add(SystemNotification(
                recipient_role="ALL",
                title="Weekly Automation Blocked (Stale Data)",
                message=msg,
                category="AUTOMATION",
                is_read=False
            ))
            db.commit()
            return {
                "success": False,
                "status": "BLOCKED_STALE_DATA",
                "message": msg,
                "freshness": freshness
            }

        # Safeguard 2: Idempotency (using IST Monday-Sunday ISO week)
        ist_now = datetime.datetime.now(ZoneInfo(settings.TIMEZONE)).replace(tzinfo=None)
        current_year, current_week, _ = ist_now.isocalendar()
        job_tag = f"WEEKLY_STATEMENT_W{current_year}_{current_week}"

        existing_job = db.query(AutomationJob).filter(
            AutomationJob.job_name == job_tag,
            AutomationJob.status == "COMPLETED"
        ).first()

        if existing_job and not force and not dry_run:
            return {
                "success": False,
                "status": "ALREADY_EXECUTED_THIS_WEEK",
                "message": f"Weekly statements already completed for week {current_week} of {current_year}.",
                "job_id": existing_job.id
            }

        # Retrieve template
        template = db.query(MessageTemplate).filter(
            MessageTemplate.template_name == "balaji_weekly_statement",
            MessageTemplate.is_active == True
        ).first()

        if not template:
            return {
                "success": False,
                "status": "NO_TEMPLATE",
                "message": "Active weekly statement template not found."
            }

        # Fetch eligible customers (eager load invoices to avoid N+1 across 700-900 customers)
        all_customers = (
            db.query(Customer)
            .options(joinedload(Customer.invoices))
            .filter(
                Customer.status == "ACTIVE",
                Customer.opt_out == False,
                Customer.whatsapp_opt_in == True
            )
            .all()
        )

        eligible = []
        for c in all_customers:
            calc = cls.calculate_customer_outstanding(c)
            if calc["total_outstanding"] > Decimal("0.00"):
                eligible.append((c, calc))

        total_eligible = len(eligible)

        # Create automation job record
        job = AutomationJob(
            job_name=job_tag,
            job_type="WEEKLY_STATEMENT",
            scheduled_at=now,
            started_at=now,
            status="RUNNING",
            total_targets=total_eligible
        )
        if not dry_run:
            db.add(job)
            db.commit()
            db.refresh(job)

        provider = get_whatsapp_provider(db)
        success_count = 0
        fail_count = 0
        results_preview = []

        if dry_run:
            for customer, calc in eligible:
                formatted_amount = f"{calc['total_outstanding']:,.2f}"
                message_body = (
                    template.body_text
                    .replace("{{customer_name}}", customer.customer_name)
                    .replace("{{outstanding_amount}}", formatted_amount)
                    .replace("{{invoice_details}}", calc["invoice_details"])
                )
                results_preview.append({
                    "customer_name": customer.customer_name,
                    "phone": customer.normalized_phone,
                    "outstanding": str(calc["total_outstanding"]),
                    "message_preview": message_body[:200]
                })
                success_count += 1
        else:
            # Process in chunks of 100 with bounded concurrency (scales cleanly to 900+ customers)
            chunk_size = 100
            for i in range(0, len(eligible), chunk_size):
                chunk = eligible[i:i + chunk_size]
                batch_records = []
                batch_payloads = []

                for customer, calc in chunk:
                    formatted_amount = f"{calc['total_outstanding']:,.2f}"
                    message_body = (
                        template.body_text
                        .replace("{{customer_name}}", customer.customer_name)
                        .replace("{{outstanding_amount}}", formatted_amount)
                        .replace("{{invoice_details}}", calc["invoice_details"])
                    )
                    components = [
                        {
                            "type": "body",
                            "parameters": [
                                {"type": "text", "text": sanitize_template_param(customer.customer_name)},
                                {"type": "text", "text": sanitize_template_param(formatted_amount)},
                                {"type": "text", "text": calc["invoice_details_api"]}
                            ]
                        }
                    ]
                    msg_record = WhatsAppMessage(
                        customer_id=customer.id,
                        phone_number=customer.normalized_phone,
                        message_type="STATEMENT",
                        template_id=template.id,
                        campaign_id=None,
                        content_preview=message_body,
                        status="SENDING",
                        scheduled_at=now,
                        sent_at=now
                    )
                    db.add(msg_record)
                    batch_records.append(msg_record)
                    batch_payloads.append({
                        "phone": customer.normalized_phone,
                        "template_name": template.template_name,
                        "language_code": template.language,
                        "components": components
                    })

                db.flush()
                results = await dispatch_provider_batch(provider, batch_payloads, concurrency=10)

                done_at = datetime.datetime.utcnow()
                for msg_record, send_result in zip(batch_records, results):
                    if send_result["success"]:
                        msg_record.status = send_result["status"]
                        msg_record.whatsapp_message_id = send_result["message_id"]
                        msg_record.delivered_at = done_at if send_result["status"] == "SENT" else None
                        success_count += 1
                    else:
                        msg_record.status = "FAILED"
                        msg_record.failure_reason = send_result.get("failure_reason", "Provider dispatch error")
                        fail_count += 1

                db.commit()

        if not dry_run:
            # Finalize AutomationJob
            job.completed_at = datetime.datetime.utcnow()
            job.total_targets = total_eligible
            job.success_count = success_count
            job.fail_count = fail_count
            job.status = "COMPLETED" if fail_count == 0 else "PARTIAL"

        db.add(AuditLog(
            user_name=triggered_by_username,
            action="EXECUTE_WEEKLY_STATEMENT",
            entity_type="AutomationJob",
            entity_id=str(job.id) if not dry_run else "DRY_RUN",
            details={
                "dry_run": dry_run,
                "targets": total_eligible,
                "success": success_count,
                "failed": fail_count
            }
        ))

        db.add(SystemNotification(
            recipient_role="ALL",
            title="Weekly Statements Completed" if not dry_run else "Dry-Run Simulation Completed",
            message=f"{success_count} statements processed ({fail_count} errors) for Balaji Traders.",
            category="AUTOMATION",
            is_read=False
        ))

        db.commit()

        return {
            "success": True,
            "dry_run": dry_run,
            "job_id": job.id if not dry_run else None,
            "total_targets": total_eligible,
            "success_count": success_count,
            "fail_count": fail_count,
            "preview_items": results_preview[:15] if dry_run else []
        }

    @classmethod
    async def send_single_statement(
        cls,
        db: Session,
        customer_id: int,
        triggered_by: str = "Admin Manual"
    ) -> Dict[str, Any]:
        customer = db.query(Customer).filter(Customer.id == customer_id).first()
        if not customer:
            return {"success": False, "message": "Customer not found"}

        if customer.opt_out or not customer.whatsapp_opt_in:
            return {"success": False, "message": "Customer has opted out of WhatsApp messages."}

        calc = cls.calculate_customer_outstanding(customer)
        if calc["total_outstanding"] <= Decimal("0.00"):
            return {"success": False, "message": "Customer has zero outstanding balance."}

        template = db.query(MessageTemplate).filter(
            MessageTemplate.template_name == "balaji_weekly_statement"
        ).first()

        formatted_amount = f"{calc['total_outstanding']:,.2f}"
        message_body = (
            template.body_text
            .replace("{{customer_name}}", customer.customer_name)
            .replace("{{outstanding_amount}}", formatted_amount)
            .replace("{{invoice_details}}", calc["invoice_details"])
        )

        provider = get_whatsapp_provider(db)
        components = [
            {
                "type": "body",
                "parameters": [
                    {"type": "text", "text": sanitize_template_param(customer.customer_name)},
                    {"type": "text", "text": sanitize_template_param(formatted_amount)},
                    {"type": "text", "text": calc["invoice_details_api"]}
                ]
            }
        ]

        now = datetime.datetime.utcnow()
        msg_record = WhatsAppMessage(
            customer_id=customer.id,
            phone_number=customer.normalized_phone,
            message_type="STATEMENT",
            template_id=template.id,
            content_preview=message_body,
            status="SENDING",
            scheduled_at=now,
            sent_at=now
        )
        db.add(msg_record)
        db.flush()

        send_result = await provider.send_template_message(
            recipient_phone=customer.normalized_phone,
            template_name=template.template_name,
            language_code=template.language,
            components=components
        )

        if send_result["success"]:
            msg_record.status = send_result["status"]
            msg_record.whatsapp_message_id = send_result["message_id"]
            msg_record.delivered_at = now
        else:
            msg_record.status = "FAILED"
            msg_record.failure_reason = send_result.get("failure_reason", "Dispatch error")

        db.commit()
        return {
            "success": send_result["success"],
            "message_id": msg_record.id,
            "status": msg_record.status,
            "failure_reason": msg_record.failure_reason
        }
