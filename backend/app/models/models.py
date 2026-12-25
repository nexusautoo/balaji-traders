import datetime
from sqlalchemy import (
    Column, Integer, String, Boolean, DateTime, Numeric, Text, ForeignKey, JSON, LargeBinary, UniqueConstraint
)
from sqlalchemy.orm import relationship
from app.database import Base


class UserRole(str):
    SUPER_ADMIN = "SUPER_ADMIN"
    BUSINESS_OWNER = "BUSINESS_OWNER"


BATCH_DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"]
BATCH_SIZE = 150


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(100), unique=True, index=True, nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=False)
    role = Column(String(50), default=UserRole.BUSINESS_OWNER, nullable=False)
    is_active = Column(Boolean, default=True)
    token_version = Column(Integer, default=1, nullable=False)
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
    customer_code = Column(String(100), unique=True, index=True, nullable=False)
    customer_name = Column(String(255), nullable=False, index=True)
    ledger_name = Column(String(255), nullable=True)
    business_name = Column(String(255), nullable=True)
    city = Column(String(120), nullable=True)
    mobile = Column(String(100), nullable=False, index=True)
    normalized_phone = Column(String(50), nullable=False, index=True)
    address = Column(Text, nullable=True)
    email = Column(String(255), nullable=True)
    notes = Column(Text, nullable=True)
    whatsapp_opt_in = Column(Boolean, default=True)
    opt_out = Column(Boolean, default=False)
    marketing_opt_in = Column(Boolean, default=True)
    opt_in_source = Column(String(100), nullable=True)
    opt_in_timestamp = Column(DateTime, nullable=True)
    last_contact_at = Column(DateTime, nullable=True)
    created_by_role = Column(String(50), nullable=True, index=True)
    created_by_user_id = Column(Integer, nullable=True)
    whatsapp_profile_name = Column(String(255), nullable=True)
    status = Column(String(50), default="ACTIVE")
    batch_day = Column(String(20), nullable=True, index=True)  # MONDAY..SATURDAY or UNASSIGNED
    batch_position = Column(Integer, nullable=True, index=True)  # 1..150 within day batch
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    invoices = relationship("Invoice", back_populates="customer", cascade="all, delete-orphan")
    messages = relationship("WhatsAppMessage", back_populates="customer")
    category_links = relationship(
        "CustomerCategoryLink",
        back_populates="customer",
        cascade="all, delete-orphan",
    )


class CustomerCategory(Base):
    __tablename__ = "customer_categories"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), unique=True, index=True, nullable=False)
    slug = Column(String(150), unique=True, index=True, nullable=False)
    description = Column(Text, nullable=True)
    color = Column(String(40), default="blue", nullable=False)
    is_default = Column(Boolean, default=False, nullable=False)
    created_by_role = Column(String(50), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    customer_links = relationship(
        "CustomerCategoryLink",
        back_populates="category",
        cascade="all, delete-orphan",
    )


class CustomerCategoryLink(Base):
    __tablename__ = "customer_category_links"
    __table_args__ = (
        UniqueConstraint("customer_id", "category_id", name="uq_customer_category_link"),
    )

    id = Column(Integer, primary_key=True, index=True)
    customer_id = Column(Integer, ForeignKey("customers.id", ondelete="CASCADE"), nullable=False, index=True)
    category_id = Column(Integer, ForeignKey("customer_categories.id", ondelete="CASCADE"), nullable=False, index=True)
    assigned_by_role = Column(String(50), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    customer = relationship("Customer", back_populates="category_links")
    category = relationship("CustomerCategory", back_populates="customer_links")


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
    status = Column(String(50), default="PENDING")
    tally_guid = Column(String(255), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    customer = relationship("Customer", back_populates="invoices")


class TallyImport(Base):
    __tablename__ = "tally_imports"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(255), nullable=False)
    file_type = Column(String(50), nullable=False)
    file_size = Column(Integer, nullable=False)
    worksheet_name = Column(String(100), nullable=True)
    total_rows = Column(Integer, default=0)
    imported_rows = Column(Integer, default=0)
    updated_rows = Column(Integer, default=0)
    skipped_rows = Column(Integer, default=0)
    error_count = Column(Integer, default=0)
    status = Column(String(50), default="SUCCESS")
    error_report = Column(JSON, nullable=True)
    imported_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    imported_by_user = relationship("User", back_populates="tally_imports")


class MessageTemplate(Base):
    __tablename__ = "message_templates"

    id = Column(Integer, primary_key=True, index=True)
    template_name = Column(String(100), unique=True, index=True, nullable=False)
    meta_template_id = Column(String(100), nullable=True)
    category = Column(String(50), default="MARKETING")  # MARKETING, UTILITY
    language = Column(String(20), default="en")
    header_type = Column(String(20), default="NONE")  # NONE, TEXT, IMAGE
    header_text = Column(String(255), nullable=True)
    body_text = Column(Text, nullable=False)
    footer_text = Column(String(255), nullable=True)
    variables = Column(JSON, default=list)
    components_json = Column(JSON, nullable=True)
    approval_status = Column(String(50), default="PENDING")  # APPROVED, PENDING, REJECTED
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    messages = relationship("WhatsAppMessage", back_populates="template")
    campaigns = relationship("Campaign", back_populates="template")


class CampaignMedia(Base):
    """Stores uploaded promotional JPG/JPEG/PNG images safely across cloud restarts."""
    __tablename__ = "campaign_media"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(255), nullable=False)
    content_type = Column(String(100), nullable=False)
    size_bytes = Column(Integer, nullable=False)
    data = Column(LargeBinary, nullable=False)
    meta_media_id = Column(String(100), nullable=True)
    uploaded_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class Campaign(Base):
    __tablename__ = "campaigns"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    batch_day = Column(String(20), nullable=True, index=True)  # MONDAY..SATURDAY
    message_text = Column(Text, nullable=True)
    template_id = Column(Integer, ForeignKey("message_templates.id"), nullable=True)
    template_name = Column(String(100), nullable=True)
    media_id = Column(Integer, ForeignKey("campaign_media.id"), nullable=True)
    image_filename = Column(String(255), nullable=True)
    image_mime_type = Column(String(100), nullable=True)
    meta_media_id = Column(String(100), nullable=True)
    week_key = Column(String(20), nullable=True, index=True)  # e.g. 2026-W49
    idempotency_key = Column(String(64), unique=True, nullable=True, index=True)
    audience_type = Column(String(50), default="BATCH")
    targeting_mode = Column(String(30), default="BATCH")  # CATEGORY, ALL_OPTED_IN, BATCH
    category_ids = Column(JSON, nullable=True)
    category_name = Column(String(255), nullable=True)
    template_params = Column(JSON, nullable=True)
    target_count = Column(Integer, default=0)
    excluded_count = Column(Integer, default=0)
    submitted_count = Column(Integer, default=0)
    sent_count = Column(Integer, default=0)
    delivered_count = Column(Integer, default=0)
    read_count = Column(Integer, default=0)
    failed_count = Column(Integer, default=0)
    pending_count = Column(Integer, default=0)
    status = Column(String(50), default="QUEUED")  # QUEUED, SENDING, COMPLETED, PARTIAL, FAILED, CANCELLED
    error_summary = Column(Text, nullable=True)
    approved_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    scheduled_for = Column(DateTime, nullable=True)
    started_at = Column(DateTime, nullable=True)
    worker_heartbeat_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    template = relationship("MessageTemplate", back_populates="campaigns")
    media = relationship("CampaignMedia")
    creator = relationship("User", foreign_keys=[created_by_id], back_populates="created_campaigns")
    approver = relationship("User", foreign_keys=[approved_by_id], back_populates="approved_campaigns")
    messages = relationship("WhatsAppMessage", back_populates="campaign")


class FestivalGreeting(Base):
    __tablename__ = "festival_greetings"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    festival_date = Column(DateTime, nullable=False)
    scheduled_time = Column(String(10), default="09:00")
    template_id = Column(Integer, ForeignKey("message_templates.id"), nullable=False)
    audience_type = Column(String(50), default="ALL")
    is_active = Column(Boolean, default=True)
    status = Column(String(50), default="SCHEDULED")
    sent_count = Column(Integer, default=0)
    delivered_count = Column(Integer, default=0)
    failed_count = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)


class WhatsAppMessage(Base):
    __tablename__ = "whatsapp_messages"
    __table_args__ = (
        UniqueConstraint(
            "campaign_id",
            "customer_id",
            name="uq_campaign_customer_message"
        ),
    )

    id = Column(Integer, primary_key=True, index=True)

    # Nullable allows test messages that are not linked to CRM customers.
    customer_id = Column(
        Integer,
        ForeignKey("customers.id"),
        nullable=True,
        index=True
    )

    conversation_id = Column(
        Integer,
        ForeignKey("conversations.id"),
        nullable=True,
        index=True
    )

    customer_name_snapshot = Column(String(255), nullable=True)
    phone_number = Column(String(50), nullable=False)
    message_type = Column(String(50), default="PROMOTION")  # PROMOTION, INBOX_REPLY, INBOX_TEMPLATE, TEST
    batch_day = Column(String(20), nullable=True, index=True)
    category_name = Column(String(255), nullable=True)

    template_id = Column(
        Integer,
        ForeignKey("message_templates.id"),
        nullable=True
    )

    campaign_id = Column(
        Integer,
        ForeignKey("campaigns.id"),
        nullable=True,
        index=True
    )

    festival_id = Column(
        Integer,
        ForeignKey("festival_greetings.id"),
        nullable=True
    )

    content_preview = Column(Text, nullable=False)
    whatsapp_message_id = Column(String(255), nullable=True, index=True)
    meta_media_id = Column(String(160), nullable=True)

    status = Column(
        String(50),
        default="QUEUED",
        index=True
    )

    error_code = Column(String(50), nullable=True)
    failure_reason = Column(Text, nullable=True)
    api_response_raw = Column(JSON, nullable=True)

    retry_count = Column(Integer, default=0)
    last_retry_at = Column(DateTime, nullable=True)
    scheduled_at = Column(DateTime, nullable=True)
    sent_at = Column(DateTime, nullable=True)
    delivered_at = Column(DateTime, nullable=True)
    read_at = Column(DateTime, nullable=True)
    failed_at = Column(DateTime, nullable=True)
    sent_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(
        DateTime,
        default=datetime.datetime.utcnow,
        onupdate=datetime.datetime.utcnow
    )

    customer = relationship("Customer", back_populates="messages")
    template = relationship("MessageTemplate", back_populates="messages")
    campaign = relationship("Campaign", back_populates="messages")

class AutomationJob(Base):
    __tablename__ = "automation_jobs"

    id = Column(Integer, primary_key=True, index=True)
    job_name = Column(String(255), nullable=False)
    job_type = Column(String(50), nullable=False)
    scheduled_at = Column(DateTime, nullable=False)
    started_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    status = Column(String(50), default="PENDING")
    total_targets = Column(Integer, default=0)
    success_count = Column(Integer, default=0)
    fail_count = Column(Integer, default=0)
    error_details = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class BillingRecord(Base):
    __tablename__ = "billing_records"

    id = Column(Integer, primary_key=True, index=True)
    billing_cycle_month = Column(String(7), nullable=False, unique=True)
    setup_fee = Column(Numeric(10, 2), default=0.0)
    monthly_subscription = Column(Numeric(10, 2), default=6000.0)
    onsite_visits_count = Column(Integer, default=2)
    onsite_visit_charges = Column(Numeric(10, 2), default=3000.0)
    additional_campaigns_count = Column(Integer, default=0)
    additional_campaign_charges = Column(Numeric(10, 2), default=0.0)
    extra_usage_charges = Column(Numeric(10, 2), default=0.0)
    total_amount = Column(Numeric(10, 2), default=9000.0)
    paid_amount = Column(Numeric(10, 2), default=0.0)
    payment_status = Column(String(50), default="UNPAID")
    payment_date = Column(DateTime, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)


class SystemNotification(Base):
    __tablename__ = "system_notifications"

    id = Column(Integer, primary_key=True, index=True)
    recipient_role = Column(String(50), default="ALL")
    title = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    category = Column(String(50), default="SYSTEM")
    is_read = Column(Boolean, default=False)
    link = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    user_name = Column(String(255), nullable=False)
    action = Column(String(100), nullable=False)
    entity_type = Column(String(100), nullable=True)
    entity_id = Column(String(100), nullable=True)
    details = Column(JSON, nullable=True)
    ip_address = Column(String(50), nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    user = relationship("User", back_populates="audit_logs")


class CampaignGrant(Base):
    __tablename__ = "campaign_grants"

    id = Column(Integer, primary_key=True, index=True)
    billing_month = Column(String(7), nullable=False, index=True)
    extra_campaigns = Column(Integer, default=1, nullable=False)
    amount_charged = Column(Numeric(10, 2), default=0.0)
    notes = Column(Text, nullable=True)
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


class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(Integer, primary_key=True, index=True)
    customer_id = Column(Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True)
    phone_number = Column(String(50), unique=True, index=True, nullable=False)
    customer_name = Column(String(255), nullable=True)
    whatsapp_profile_name = Column(String(255), nullable=True)
    last_message_preview = Column(Text, nullable=True)
    last_message_type = Column(String(40), nullable=True)
    last_message_direction = Column(String(20), nullable=True)  # INCOMING | OUTGOING
    last_message_at = Column(DateTime, nullable=True, index=True)
    last_incoming_at = Column(DateTime, nullable=True, index=True)
    last_incoming_meta_ts = Column(Integer, nullable=True)  # Meta Unix epoch seconds of customer's latest incoming message
    unread_count = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)

    customer = relationship("Customer")
    incoming_messages = relationship(
        "InboxMessage",
        back_populates="conversation",
        cascade="all, delete-orphan",
    )


class InboxMessage(Base):
    __tablename__ = "inbox_messages"

    id = Column(Integer, primary_key=True, index=True)
    conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_id = Column(Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True)
    phone_number = Column(String(50), nullable=False, index=True)
    wamid = Column(String(255), unique=True, index=True, nullable=False)
    message_type = Column(String(40), default="text", nullable=False)
    text_body = Column(Text, nullable=True)
    caption = Column(Text, nullable=True)
    media_id = Column(String(255), nullable=True)
    media_mime_type = Column(String(255), nullable=True)
    media_filename = Column(String(255), nullable=True)
    media_sha256 = Column(String(128), nullable=True)
    interactive_payload = Column(JSON, nullable=True)
    raw_payload = Column(JSON, nullable=True)
    meta_timestamp = Column(Integer, nullable=False)  # Official Meta Unix seconds timestamp
    received_at = Column(DateTime, default=datetime.datetime.utcnow)
    is_read_by_staff = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    conversation = relationship("Conversation", back_populates="incoming_messages")
    customer = relationship("Customer")


class WebhookEventLog(Base):
    __tablename__ = "webhook_event_logs"

    id = Column(Integer, primary_key=True, index=True)
    http_status = Column(Integer, nullable=False, default=200)
    signature_valid = Column(Boolean, nullable=True)
    messages_count = Column(Integer, default=0)
    statuses_count = Column(Integer, default=0)
    event_summary = Column(String(255), nullable=True)
    error_detail = Column(Text, nullable=True)
    received_at = Column(DateTime, default=datetime.datetime.utcnow, index=True)
