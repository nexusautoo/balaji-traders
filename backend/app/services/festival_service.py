import datetime
from typing import Dict, Any, List
from sqlalchemy.orm import Session
from app.models.models import FestivalGreeting, Customer, WhatsAppMessage, MessageTemplate, AuditLog, SystemNotification, User
from app.integrations.whatsapp_provider import (
    get_whatsapp_provider, dispatch_provider_batch, is_valid_phone, sanitize_template_param
)

class FestivalService:
    @classmethod
    async def dispatch_festival_greeting(
        cls,
        db: Session,
        festival_id: int,
        executed_by: User
    ) -> Dict[str, Any]:
        festival = db.query(FestivalGreeting).filter(FestivalGreeting.id == festival_id).first()
        if not festival:
            return {"success": False, "message": "Festival greeting not found"}

        template = db.query(MessageTemplate).filter(MessageTemplate.id == festival.template_id).first()
        if not template:
            return {"success": False, "message": "Template not found"}

        recipients = db.query(Customer).filter(
            Customer.status == "ACTIVE",
            Customer.opt_out == False,
            Customer.whatsapp_opt_in == True
        ).all()

        if not recipients:
            return {"success": False, "message": "No active recipients with WhatsApp opt-in found"}

        festival.status = "PROCESSING"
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
                body_text = (
                    template.body_text
                    .replace("{{customer_name}}", cust.customer_name)
                    .replace("{{festival_name}}", festival.name)
                )
                components = [
                    {
                        "type": "body",
                        "parameters": [
                            {"type": "text", "text": sanitize_template_param(cust.customer_name)},
                            {"type": "text", "text": sanitize_template_param(festival.name)}
                        ]
                    }
                ]
                msg = WhatsAppMessage(
                    customer_id=cust.id,
                    phone_number=cust.normalized_phone,
                    message_type="FESTIVAL",
                    template_id=template.id,
                    festival_id=festival.id,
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
                    msg.failure_reason = send_res.get("failure_reason", "Festival dispatch error")
                    fail_count += 1

            db.commit()

        festival.sent_count = success_count
        festival.failed_count = fail_count
        festival.delivered_count = success_count
        festival.status = "COMPLETED"

        db.add(AuditLog(
            user_id=executed_by.id,
            user_name=executed_by.full_name,
            action="DISPATCH_FESTIVAL",
            entity_type="FestivalGreeting",
            entity_id=str(festival.id),
            details={"name": festival.name, "sent": success_count, "failed": fail_count}
        ))

        db.add(SystemNotification(
            recipient_role="ALL",
            title=f"Festival Greetings Sent: {festival.name}",
            message=f"{success_count} festival greetings dispatched to Balaji Traders customers.",
            category="WHATSAPP",
            is_read=False
        ))

        db.commit()
        return {
            "success": True,
            "festival_id": festival.id,
            "sent_count": success_count,
            "failed_count": fail_count
        }
