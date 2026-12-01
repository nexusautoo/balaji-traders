import datetime
from decimal import Decimal
from app.config import settings
from app.database import engine, Base, SessionLocal
from app.models.models import (
    User, UserRole, MessageTemplate, BillingRecord, SystemSetting,
    AuditLog, SystemNotification
)
from app.security.auth import get_password_hash

def init_database():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        # 1. Seed Super Admin
        admin_user = db.query(User).filter(User.username == "nexus_admin").first()
        if not admin_user:
            admin_user = User(
                username="nexus_admin",
                email="admin@nexussolutions.tech",
                full_name="P. Vishruth (Nexus Solutions)",
                hashed_password=get_password_hash(settings.ADMIN_DEFAULT_PASSWORD),
                role=UserRole.SUPER_ADMIN,
                is_active=True
            )
            db.add(admin_user)
            db.commit()
            db.refresh(admin_user)
            print("[INFO] Created Super Admin: nexus_admin")

        # 2. Seed Business Owner
        owner_user = db.query(User).filter(User.username == "balaji_owner").first()
        if not owner_user:
            owner_user = User(
                username="balaji_owner",
                email="mukesh@balajitraders.com",
                full_name="Mukesh Kanodia (Balaji Traders)",
                hashed_password=get_password_hash(settings.OWNER_DEFAULT_PASSWORD),
                role=UserRole.BUSINESS_OWNER,
                is_active=True
            )
            db.add(owner_user)
            db.commit()
            db.refresh(owner_user)
            print("[INFO] Created Business Owner: balaji_owner")

        # 3. Seed Default Templates
        statement_template = db.query(MessageTemplate).filter(
            MessageTemplate.template_name == "balaji_weekly_statement"
        ).first()
        if not statement_template:
            statement_template = MessageTemplate(
                template_name="balaji_weekly_statement",
                meta_template_id="meta_tmpl_statement_v1",
                category="UTILITY",
                language="en_US",
                header_text="BALAJI TRADERS - Payment Statement",
                body_text=(
                    "Dear {{customer_name}},\n\n"
                    "Greetings from BALAJI TRADERS!\n\n"
                    "Here is your latest outstanding payment summary:\n\n"
                    "Total Outstanding: ₹{{outstanding_amount}}\n\n"
                    "Pending Invoices:\n{{invoice_details}}\n\n"
                    "Kindly arrange the payment at your convenience.\n\n"
                    "For any clarification, please contact BALAJI TRADERS.\n\n"
                    "Thank you for your business."
                ),
                footer_text="Balaji Traders, Hyderabad",
                variables=["customer_name", "outstanding_amount", "invoice_details"],
                approval_status="APPROVED",
                is_active=True
            )
            db.add(statement_template)

        promo_template = db.query(MessageTemplate).filter(
            MessageTemplate.template_name == "balaji_promotional_offer"
        ).first()
        if not promo_template:
            promo_template = MessageTemplate(
                template_name="balaji_promotional_offer",
                meta_template_id="meta_tmpl_promo_v1",
                category="MARKETING",
                language="en_US",
                header_text="Exclusive Trade Offer",
                body_text=(
                    "Dear {{customer_name}},\n\n"
                    "Special seasonal offer from BALAJI TRADERS!\n"
                    "Avail exclusive wholesale discounts on bulk bookings this week.\n\n"
                    "Contact our Hyderabad counter or reply to this message.\n"
                    "Reply STOP to unsubscribe."
                ),
                footer_text="Terms & Conditions apply",
                variables=["customer_name"],
                approval_status="APPROVED",
                is_active=True
            )
            db.add(promo_template)

        festival_template = db.query(MessageTemplate).filter(
            MessageTemplate.template_name == "balaji_festival_greeting"
        ).first()
        if not festival_template:
            festival_template = MessageTemplate(
                template_name="balaji_festival_greeting",
                meta_template_id="meta_tmpl_festival_v1",
                category="MARKETING",
                language="en_US",
                header_text="Festive Greetings",
                body_text=(
                    "Dear {{customer_name}},\n\n"
                    "BALAJI TRADERS wishes you and your family a very happy and joyous {{festival_name}}!\n"
                    "May this festive season bring prosperity, success, and good health to your business."
                ),
                footer_text="Warm regards from Mukesh Kanodia & Team",
                variables=["customer_name", "festival_name"],
                approval_status="APPROVED",
                is_active=True
            )
            db.add(festival_template)

        # 4. Seed Current Month Billing Record
        current_month_str = datetime.datetime.utcnow().strftime("%Y-%m")
        existing_billing = db.query(BillingRecord).filter(
            BillingRecord.billing_cycle_month == current_month_str
        ).first()
        if not existing_billing:
            billing = BillingRecord(
                billing_cycle_month=current_month_str,
                setup_fee=Decimal("30000.00"),
                monthly_subscription=Decimal("6000.00"),
                onsite_visits_count=2,
                onsite_visit_charges=Decimal("3000.00"),
                additional_campaigns_count=0,
                additional_campaign_charges=Decimal("0.00"),
                extra_usage_charges=Decimal("0.00"),
                total_amount=Decimal("39000.00"),  # 30000 setup + 6000 sub + 3000 visits
                paid_amount=Decimal("0.00"),
                payment_status="UNPAID",
                notes="Initial setup and deployment month for Balaji Traders."
            )
            db.add(billing)

        # 5. Seed System Settings
        defaults = {
            "whatsapp_provider": "mock",
            "whatsapp_phone_number_id": "109876543210123",
            "whatsapp_business_account_id": "987654321098765",
            "monday_execution_time": "10:00",
            "monday_catchup_enabled": "true",
            "monthly_campaign_limit": "2",
            "staleness_threshold_days": "7",
            "client_name": "Balaji Traders",
            "client_owner": "Mukesh Kanodia",
            "vendor_name": "Nexus Solutions",
            "vendor_contact": "P. Vishruth"
        }
        for k, v in defaults.items():
            if not db.query(SystemSetting).filter(SystemSetting.key == k).first():
                db.add(SystemSetting(key=k, value=v, description=f"Default setting for {k}"))

        # 6. Seed Welcome Notification
        if not db.query(SystemNotification).first():
            db.add(SystemNotification(
                recipient_role="ALL",
                title="System Initialized",
                message="Balaji Traders WhatsApp Business Automation platform successfully deployed with Nexus Solutions.",
                category="SYSTEM",
                is_read=False
            ))

        db.commit()
        print("[INFO] Database initialization & seeding completed.")
    except Exception as e:
        db.rollback()
        print(f"[ERROR] Error initializing database: {e}")
        raise e
    finally:
        db.close()

if __name__ == "__main__":
    init_database()
