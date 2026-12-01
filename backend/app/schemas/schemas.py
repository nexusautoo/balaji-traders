from pydantic import BaseModel, Field
from typing import List, Optional, Any, Dict
from datetime import datetime
from decimal import Decimal

# --- AUTH SCHEMAS ---
class LoginRequest(BaseModel):
    username: str
    password: str

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: "UserResponse"

class UserCreate(BaseModel):
    username: str
    email: str
    password: str
    full_name: str
    role: str = "BUSINESS_OWNER"

class UserUpdate(BaseModel):
    email: Optional[str] = None
    full_name: Optional[str] = None
    role: Optional[str] = None
    is_active: Optional[bool] = None

class PasswordChangeRequest(BaseModel):
    current_password: str
    new_password: str

class AdminResetOwnerPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=6)

class UserResponse(BaseModel):
    id: int
    username: str
    email: str
    full_name: str
    role: str
    is_active: bool
    last_login_at: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True

# --- CUSTOMER SCHEMAS ---
class CustomerBase(BaseModel):
    customer_code: str
    customer_name: str
    ledger_name: Optional[str] = None
    mobile: str
    address: Optional[str] = None
    email: Optional[str] = None
    whatsapp_opt_in: bool = True
    opt_out: bool = False
    status: str = "ACTIVE"

class CustomerCreate(CustomerBase):
    pass

class CustomerUpdate(BaseModel):
    customer_name: Optional[str] = None
    ledger_name: Optional[str] = None
    mobile: Optional[str] = None
    address: Optional[str] = None
    email: Optional[str] = None
    whatsapp_opt_in: Optional[bool] = None
    opt_out: Optional[bool] = None
    status: Optional[str] = None

class CustomerResponse(CustomerBase):
    id: int
    normalized_phone: str
    created_at: datetime
    updated_at: datetime
    total_invoices: Optional[int] = 0
    total_outstanding: Optional[Decimal] = Decimal("0.00")

    class Config:
        from_attributes = True

# --- INVOICE SCHEMAS ---
class InvoiceBase(BaseModel):
    invoice_number: str
    invoice_date: datetime
    due_date: Optional[datetime] = None
    invoice_amount: Decimal
    received_amount: Decimal = Decimal("0.00")
    outstanding_amount: Decimal
    status: str = "PENDING"
    notes: Optional[str] = None

class InvoiceCreate(InvoiceBase):
    customer_id: int

class InvoiceUpdate(BaseModel):
    received_amount: Optional[Decimal] = None
    outstanding_amount: Optional[Decimal] = None
    status: Optional[str] = None
    notes: Optional[str] = None

class InvoiceResponse(InvoiceBase):
    id: int
    customer_id: int
    tally_guid: Optional[str] = None
    customer_name: Optional[str] = None
    customer_mobile: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True

class CustomerDetailResponse(CustomerResponse):
    invoices: List[InvoiceResponse] = []
    messages: List[Any] = []

# --- TALLY IMPORT SCHEMAS ---
class TallyColumnMapping(BaseModel):
    customer_code: str
    customer_name: str
    mobile: str
    invoice_number: str
    invoice_date: str
    invoice_amount: str
    received_amount: Optional[str] = None
    outstanding_amount: Optional[str] = None
    due_date: Optional[str] = None
    address: Optional[str] = None
    email: Optional[str] = None

class TallyImportPreviewResponse(BaseModel):
    filename: str
    file_type: str
    sheets: List[str]
    selected_sheet: str
    total_preview_rows: int
    columns: List[str]
    preview_data: List[Dict[str, Any]]
    suggested_mapping: Dict[str, str]

class TallyImportConfirmRequest(BaseModel):
    filename: str
    worksheet_name: Optional[str] = None
    column_mapping: Dict[str, str]
    is_full_snapshot: bool = True

class TallyImportResponse(BaseModel):
    id: int
    filename: str
    file_type: str
    total_rows: int
    imported_rows: int
    updated_rows: int
    skipped_rows: int
    error_count: int
    status: str
    error_report: Optional[Any] = None
    created_at: datetime

    class Config:
        from_attributes = True

# --- MESSAGE TEMPLATE SCHEMAS ---
class MessageTemplateCreate(BaseModel):
    template_name: str
    meta_template_id: Optional[str] = None
    category: str = "UTILITY"
    language: str = "en_US"
    header_text: Optional[str] = None
    body_text: str
    footer_text: Optional[str] = None
    variables: List[str] = []
    approval_status: str = "APPROVED"

class MessageTemplateUpdate(BaseModel):
    header_text: Optional[str] = None
    body_text: Optional[str] = None
    footer_text: Optional[str] = None
    variables: Optional[List[str]] = None
    approval_status: Optional[str] = None
    is_active: Optional[bool] = None

class MessageTemplateResponse(BaseModel):
    id: int
    template_name: str
    meta_template_id: Optional[str] = None
    category: str
    language: str
    header_text: Optional[str] = None
    body_text: str
    footer_text: Optional[str] = None
    variables: List[str] = []
    approval_status: str
    is_active: bool
    created_at: datetime

    class Config:
        from_attributes = True

# --- WHATSAPP MESSAGE SCHEMAS ---
class WhatsAppMessageResponse(BaseModel):
    id: int
    customer_id: int
    customer_name: Optional[str] = None
    phone_number: str
    message_type: str
    template_id: Optional[int] = None
    campaign_id: Optional[int] = None
    festival_id: Optional[int] = None
    content_preview: str
    whatsapp_message_id: Optional[str] = None
    status: str
    failure_reason: Optional[str] = None
    retry_count: int
    scheduled_at: Optional[datetime] = None
    sent_at: Optional[datetime] = None
    delivered_at: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True

class ManualStatementSendRequest(BaseModel):
    customer_id: int
    force: bool = False

# --- CAMPAIGN SCHEMAS ---
class CampaignCreate(BaseModel):
    name: str
    description: Optional[str] = None
    template_id: int
    audience_type: str = "ALL"  # ALL, OUTSTANDING_ONLY, ZERO_BALANCE_ONLY, CUSTOM
    custom_customer_ids: Optional[List[int]] = None

class CampaignResponse(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    template_id: int
    template_name: Optional[str] = None
    audience_type: str
    target_count: int
    sent_count: int
    delivered_count: int
    failed_count: int
    status: str
    created_by_id: int
    creator_name: Optional[str] = None
    approved_by_id: Optional[int] = None
    created_at: datetime

    class Config:
        from_attributes = True

# --- FESTIVAL GREETING SCHEMAS ---
class FestivalGreetingCreate(BaseModel):
    name: str
    description: Optional[str] = None
    festival_date: datetime
    scheduled_time: str = "09:00"
    template_id: int
    audience_type: str = "ALL"

class FestivalGreetingResponse(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    festival_date: datetime
    scheduled_time: str
    template_id: int
    template_name: Optional[str] = None
    audience_type: str
    is_active: bool
    status: str
    sent_count: int
    delivered_count: int
    failed_count: int
    created_at: datetime

    class Config:
        from_attributes = True

# --- AUTOMATION JOB SCHEMAS ---
class AutomationJobResponse(BaseModel):
    id: int
    job_name: str
    job_type: str
    scheduled_at: datetime
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    status: str
    total_targets: int
    success_count: int
    fail_count: int
    error_details: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True

# --- BILLING SCHEMAS ---
class BillingRecordResponse(BaseModel):
    id: int
    billing_cycle_month: str
    setup_fee: Decimal
    monthly_subscription: Decimal
    onsite_visits_count: int
    onsite_visit_charges: Decimal
    additional_campaigns_count: int
    additional_campaign_charges: Decimal
    extra_usage_charges: Decimal
    total_amount: Decimal
    paid_amount: Decimal
    payment_status: str
    payment_date: Optional[datetime] = None
    notes: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True

class BillingRecordUpdate(BaseModel):
    paid_amount: Optional[Decimal] = None
    payment_status: Optional[str] = None
    payment_date: Optional[datetime] = None
    onsite_visits_count: Optional[int] = None
    notes: Optional[str] = None

# --- NOTIFICATION & AUDIT SCHEMAS ---
class NotificationResponse(BaseModel):
    id: int
    recipient_role: str
    title: str
    message: str
    category: str
    is_read: bool
    link: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True

class AuditLogResponse(BaseModel):
    id: int
    user_id: Optional[int] = None
    user_name: str
    action: str
    entity_type: Optional[str] = None
    entity_id: Optional[str] = None
    details: Optional[Any] = None
    ip_address: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True

# --- DASHBOARD & ANALYTICS SCHEMAS ---
class AdminAnalyticsResponse(BaseModel):
    total_customers: int
    active_customers: int
    customers_with_outstanding: int
    total_outstanding_amount: Decimal
    total_invoices: int
    last_tally_import_date: Optional[datetime] = None
    is_data_stale: bool
    data_freshness_days: int
    next_monday_execution: datetime
    messages_sent_this_month: int
    messages_delivered_this_month: int
    messages_failed_this_month: int
    delivery_rate_percent: float
    campaigns_used_this_month: int
    campaigns_allowed_this_month: int
    campaigns_remaining_this_month: int
    whatsapp_provider_status: str
    scheduler_status: str
    pending_jobs_count: int
    failed_jobs_count: int
    monthly_message_volume: List[Dict[str, Any]]
    outstanding_distribution: List[Dict[str, Any]]

class OwnerAnalyticsResponse(BaseModel):
    total_customers: int
    total_outstanding_amount: Decimal
    pending_customers_count: int
    pending_invoices_count: int
    last_tally_import_date: Optional[datetime] = None
    is_data_stale: bool
    next_monday_execution: datetime
    messages_sent_this_month: int
    messages_delivered_this_month: int
    messages_failed_this_month: int
    campaigns_used_this_month: int
    campaigns_allowed_this_month: int
    campaigns_remaining_this_month: int
    upcoming_greetings_count: int
    recent_statements: List[Dict[str, Any]]
