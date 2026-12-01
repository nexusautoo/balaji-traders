import datetime
from sqlalchemy import (
    Column, Integer, String, Boolean, DateTime, Numeric, Text, ForeignKey, Enum as SQLEnum, JSON, Float
)
from sqlalchemy.orm import relationship
from app.database import Base

class UserRole(str):
    SUPER_ADMIN = "SUPER_ADMIN"
    BUSINESS_OWNER = "BUSINESS_OWNER"

class User(Base):
    __tablename__ = "users"
    
    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(100), unique=True, index=True, nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=False)
    role = Column(String(50), default=UserRole.BUSINESS_OWNER, nullable=False)  # SUPER_ADMIN or BUSINESS_OWNER
    is_active = Column(Boolean, default=True)
    last_login_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    tally_imports = relationship("TallyImport", back_populates="imported_by_user")
    created_campaigns = relationship("Campaign", foreign_keys="Campaign.created_by_id", back_populates="creator")
    approved_campaigns = relationship("Campaign", foreign_keys="Campaign.approved_by_id", back_populates="approver")
    audit_logs = relationship("AuditLog", back_populates="user")


class Customer(Base):
    __tablename__ = "customers"
    
    id = Column(Integer, primary_key=True, index=True)
    customer_code = Column(String(100), unique=True, index=True, nullable=False)  # Tally Ledger ID or Code
    customer_name = Column(String(255), nullable=False, index=True)
    ledger_name = Column(String(255), nullable=True)
    mobile = Column(String(50), nullable=False, index=True)
    normalized_phone = Column(String(50), nullable=False, index=True)  # E.164 without plus e.g. 919876543210
    address = Column(Text, nullable=True)
    email = Column(String(255), nullable=True)
    whatsapp_opt_in = Column(Boolean, default=True)
    opt_out = Column(Boolean, default=False)
    status = Column(String(50), default="ACTIVE")  # ACTIVE, INACTIVE
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    invoices = relationship("Invoice", back_populates="customer", cascade="all, delete-orphan")
    messages = relationship("WhatsAppMessage", back_populates="customer")


class Invoice(Base):
    __tablename__ = "invoices"
    
    id = Column(Integer, primary_key=True, index=True)
    invoice_number = Column(String(100), unique=True, index=True, nullable=False)
    customer_id = Column(Integer, ForeignKey("customers.id"), nullable=False, index=True)
    invoice_date = Column(DateTime, nullable=False)
    due_date = Column(DateTime, nullable=True)
    invoice_amount = Column(Numeric(12, 2), nullable=False, default=0.0)
    received_amount = Column(Numeric(12, 2), nullable=False, default=0.0)
    outstanding_amount = Column(Numeric(12, 2), nullable=False, default=0.0)
    status = Column(String(50), default="PENDING")  # PENDING, PARTIALLY_PAID, PAID, CANCELLED
    tally_guid = Column(String(255), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    customer = relationship("Customer", back_populates="invoices")


class TallyImport(Base):
    __tablename__ = "tally_imports"
    
    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(255), nullable=False)
    file_type = Column(String(50), nullable=False)  # EXCEL, CSV
    file_size = Column(Integer, nullable=False)
    worksheet_name = Column(String(100), nullable=True)
    total_rows = Column(Integer, default=0)
    imported_rows = Column(Integer, default=0)
    updated_rows = Column(Integer, default=0)
    skipped_rows = Column(Integer, default=0)
    error_count = Column(Integer, default=0)
    status = Column(String(50), default="SUCCESS")  # SUCCESS, PARTIAL, FAILED
    error_report = Column(JSON, nullable=True)
    imported_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    imported_by_user = relationship("User", back_populates="tally_imports")


class MessageTemplate(Base):
    __tablename__ = "message_templates"
    
    id = Column(Integer, primary_key=True, index=True)
    template_name = Column(String(100), unique=True, index=True, nullable=False)
    meta_template_id = Column(String(100), nullable=True)
    category = Column(String(50), default="UTILITY")  # UTILITY, MARKETING
    language = Column(String(20), default="en_US")
    header_text = Column(String(255), nullable=True)
    body_text = Column(Text, nullable=False)
    footer_text = Column(String(255), nullable=True)
    variables = Column(JSON, default=list)  # list of variable names e.g. ["customer_name", "outstanding_amount"]
    approval_status = Column(String(50), default="APPROVED")  # APPROVED, PENDING, REJECTED
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    messages = relationship("WhatsAppMessage", back_populates="template")
    campaigns = relationship("Campaign", back_populates="template")
    festivals = relationship("FestivalGreeting", back_populates="template")


class WhatsAppMessage(Base):
    __tablename__ = "whatsapp_messages"
    
    id = Column(Integer, primary_key=True, index=True)
    customer_id = Column(Integer, ForeignKey("customers.id"), nullable=False, index=True)
    phone_number = Column(String(50), nullable=False)
    message_type = Column(String(50), default="STATEMENT")  # STATEMENT, PROMOTION, FESTIVAL, SYSTEM
    template_id = Column(Integer, ForeignKey("message_templates.id"), nullable=True)
    campaign_id = Column(Integer, ForeignKey("campaigns.id"), nullable=True)
    festival_id = Column(Integer, ForeignKey("festival_greetings.id"), nullable=True)
    content_preview = Column(Text, nullable=False)
    whatsapp_message_id = Column(String(100), nullable=True, index=True)
    status = Column(String(50), default="QUEUED", index=True)  # QUEUED, SENDING, SUBMITTED, SENT, DELIVERED, READ, FAILED, CANCELLED, SKIPPED
    failure_reason = Column(Text, nullable=True)
    retry_count = Column(Integer, default=0)
    scheduled_at = Column(DateTime, nullable=True)
    sent_at = Column(DateTime, nullable=True)
    delivered_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    customer = relationship("Customer", back_populates="messages")
    template = relationship("MessageTemplate", back_populates="messages")
    campaign = relationship("Campaign", back_populates="messages")
    festival = relationship("FestivalGreeting", back_populates="messages")


class Campaign(Base):
    __tablename__ = "campaigns"
    
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    template_id = Column(Integer, ForeignKey("message_templates.id"), nullable=False)
    audience_type = Column(String(50), default="ALL")  # ALL, OUTSTANDING_ONLY, ZERO_BALANCE_ONLY, CUSTOM
    target_count = Column(Integer, default=0)
    sent_count = Column(Integer, default=0)
    delivered_count = Column(Integer, default=0)
    failed_count = Column(Integer, default=0)
    status = Column(String(50), default="DRAFT")  # DRAFT, PENDING_APPROVAL, APPROVED, QUEUED, SENDING, COMPLETED, FAILED, CANCELLED
    approved_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    scheduled_for = Column(DateTime, nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    template = relationship("MessageTemplate", back_populates="campaigns")
    creator = relationship("User", foreign_keys=[created_by_id], back_populates="created_campaigns")
    approver = relationship("User", foreign_keys=[approved_by_id], back_populates="approved_campaigns")
    messages = relationship("WhatsAppMessage", back_populates="campaign")


class FestivalGreeting(Base):
    __tablename__ = "festival_greetings"
    
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    festival_date = Column(DateTime, nullable=False)
    scheduled_time = Column(String(10), default="09:00")  # HH:MM format
    template_id = Column(Integer, ForeignKey("message_templates.id"), nullable=False)
    audience_type = Column(String(50), default="ALL")
    is_active = Column(Boolean, default=True)
    status = Column(String(50), default="SCHEDULED")  # SCHEDULED, PROCESSING, COMPLETED, CANCELLED
    sent_count = Column(Integer, default=0)
    delivered_count = Column(Integer, default=0)
    failed_count = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    template = relationship("MessageTemplate", back_populates="festivals")
    messages = relationship("WhatsAppMessage", back_populates="festival")


class AutomationJob(Base):
    __tablename__ = "automation_jobs"
    
    id = Column(Integer, primary_key=True, index=True)
    job_name = Column(String(255), nullable=False)
    job_type = Column(String(50), nullable=False)  # WEEKLY_STATEMENT, CAMPAIGN_DISPATCH, FESTIVAL_DISPATCH, SYSTEM_HEALTH
    scheduled_at = Column(DateTime, nullable=False)
    started_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    status = Column(String(50), default="PENDING")  # PENDING, RUNNING, COMPLETED, FAILED, PAUSED
    total_targets = Column(Integer, default=0)
    success_count = Column(Integer, default=0)
    fail_count = Column(Integer, default=0)
    error_details = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class BillingRecord(Base):
    __tablename__ = "billing_records"
    
    id = Column(Integer, primary_key=True, index=True)
    billing_cycle_month = Column(String(7), nullable=False, unique=True)  # YYYY-MM
    setup_fee = Column(Numeric(10, 2), default=0.0)
    monthly_subscription = Column(Numeric(10, 2), default=6000.0)
    onsite_visits_count = Column(Integer, default=2)
    onsite_visit_charges = Column(Numeric(10, 2), default=3000.0)  # 2 * 1500
    additional_campaigns_count = Column(Integer, default=0)
    additional_campaign_charges = Column(Numeric(10, 2), default=0.0)
    extra_usage_charges = Column(Numeric(10, 2), default=0.0)
    total_amount = Column(Numeric(10, 2), default=9000.0)
    paid_amount = Column(Numeric(10, 2), default=0.0)
    payment_status = Column(String(50), default="UNPAID")  # UNPAID, PARTIALLY_PAID, PAID, WAIVED
    payment_date = Column(DateTime, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)


class SystemNotification(Base):
    __tablename__ = "system_notifications"
    
    id = Column(Integer, primary_key=True, index=True)
    recipient_role = Column(String(50), default="ALL")  # ALL, SUPER_ADMIN, BUSINESS_OWNER
    title = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    category = Column(String(50), default="SYSTEM")  # TALLY, AUTOMATION, WHATSAPP, BILLING, SYSTEM
    is_read = Column(Boolean, default=False)
    link = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    user_name = Column(String(255), nullable=False)
    action = Column(String(100), nullable=False)  # LOGIN, LOGOUT, IMPORT_TALLY, SEND_STATEMENT, CREATE_CAMPAIGN, etc.
    entity_type = Column(String(100), nullable=True)
    entity_id = Column(String(100), nullable=True)
    details = Column(JSON, nullable=True)
    ip_address = Column(String(50), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    user = relationship("User", back_populates="audit_logs")


class CampaignGrant(Base):
    """Extra campaign slots granted by Super Admin (Nexus) after payment."""
    __tablename__ = "campaign_grants"

    id = Column(Integer, primary_key=True, index=True)
    billing_month = Column(String(7), nullable=False, index=True)  # YYYY-MM
    extra_campaigns = Column(Integer, default=1, nullable=False)   # how many extra slots granted
    amount_charged = Column(Numeric(10, 2), default=0.0)           # INR amount paid for extra
    notes = Column(Text, nullable=True)                             # e.g. "Paid via UPI 29 Nov 2026"
    granted_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    granted_by = relationship("User", foreign_keys=[granted_by_id])


class SystemSetting(Base):
    __tablename__ = "system_settings"
    
    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(100), unique=True, index=True, nullable=False)
    value = Column(Text, nullable=False)
    description = Column(String(255), nullable=True)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)
