from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional, Any, Dict
from datetime import datetime


# --- AUTH SCHEMAS ---
class LoginRequest(BaseModel):
    username: str
    password: str


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    email: str
    full_name: str
    role: str
    is_active: bool
    last_login_at: Optional[datetime] = None
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class PasswordChangeRequest(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=6)


class AdminResetOwnerPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=6)


# --- BATCH & CUSTOMER SCHEMAS ---
class BatchRecipientItem(BaseModel):
    id: int
    batch_day: Optional[str] = None
    batch_position: int
    global_position: int = 0
    customer_code: str
    customer_name: str
    original_mobile: str
    normalized_phone: str
    is_phone_valid: bool
    whatsapp_opt_in: bool
    opt_out: bool
    is_eligible: bool
    validation_status: str  # VALID, DUPLICATE, INVALID_PHONE, OPTED_OUT
    duplicate_reason: Optional[str] = None


class SwapOverflowRequest(BaseModel):
    target_customer_id: int
    overflow_customer_id: int


class UpdateCustomerContactRequest(BaseModel):
    mobile: Optional[str] = None
    opt_out: Optional[bool] = None


class BatchLatestCampaignSummary(BaseModel):
    id: int
    name: str
    status: str
    message_text: str
    has_image: bool
    total_recipients: int
    submitted_count: int
    sent_count: int
    delivered_count: int
    read_count: int
    failed_count: int
    pending_count: int
    week_key: Optional[str] = None
    created_at: datetime


class BatchCardSampleRecipient(BaseModel):
    batch_position: int
    global_position: int = 0
    customer_name: str
    normalized_phone: str
    validation_status: str


class BatchCardResponse(BaseModel):
    batch_day: str
    batch_number: int
    customer_range: str
    global_start: int = 1
    global_end: int = 150
    total_customers: int
    valid_customers: int
    duplicate_customers: int = 0
    invalid_customers: int
    opted_out_customers: int
    first_customer_name: Optional[str] = None
    last_customer_name: Optional[str] = None
    sample_recipients: List[BatchCardSampleRecipient] = []
    sent_this_week: bool
    latest_campaign: Optional[BatchLatestCampaignSummary] = None


class BatchRecipientsResponse(BaseModel):
    batch_day: str
    total_customers: int
    valid_customers: int
    duplicate_customers: int = 0
    invalid_customers: int
    opted_out_customers: int
    sent_this_week: bool
    this_week_campaign_names: List[str] = []
    recipients: List[BatchRecipientItem]


# --- CAMPAIGN & MEDIA SCHEMAS ---
class MediaUploadResponse(BaseModel):
    media_id: int
    filename: str
    content_type: str
    size_bytes: int
    preview_url: str


class ManualCampaignSendRequest(BaseModel):
    batch_day: Optional[str] = None
    targeting_mode: Optional[str] = None  # CATEGORY, ALL_OPTED_IN, BATCH
    category_ids: Optional[List[int]] = None
    selected_customer_ids: Optional[List[int]] = None
    excluded_customer_ids: Optional[List[int]] = None
    template_id: Optional[int] = None
    template_name: Optional[str] = None
    template_params: Optional[List[str]] = None
    header_image_url: Optional[str] = None
    campaign_name: Optional[str] = None
    message_text: str = Field("", max_length=1024)
    media_id: Optional[int] = None
    confirm_duplicate_week: bool = False
    idempotency_key: Optional[str] = Field(None, max_length=64)


class CampaignPreviewRequest(BaseModel):
    targeting_mode: str = "CATEGORY"  # CATEGORY, ALL_OPTED_IN, BATCH
    category_ids: Optional[List[int]] = None
    batch_day: Optional[str] = None


class CampaignRecipientReportItem(BaseModel):
    id: int
    customer_id: int
    customer_name: str
    original_mobile: Optional[str] = None
    phone_number: str
    status: str  # QUEUED, SENDING, SUBMITTED, SENT, DELIVERED, READ, FAILED, SKIPPED
    whatsapp_message_id: Optional[str] = None
    error_code: Optional[str] = None
    failure_reason: Optional[str] = None
    retry_count: int
    last_retry_at: Optional[datetime] = None
    sent_at: Optional[datetime] = None
    delivered_at: Optional[datetime] = None
    read_at: Optional[datetime] = None
    updated_at: datetime


class CampaignSummaryResponse(BaseModel):
    id: int
    name: str
    batch_day: str
    targeting_mode: Optional[str] = None
    category_ids: List[int] = []
    category_name: Optional[str] = None
    message_text: str
    template_name: Optional[str] = None
    media_id: Optional[int] = None
    image_filename: Optional[str] = None
    image_preview_url: Optional[str] = None
    week_key: Optional[str] = None
    target_count: int
    excluded_count: int = 0
    submitted_count: int
    sent_count: int
    delivered_count: int
    read_count: int
    failed_count: int
    pending_count: int
    progress_percent: float
    status: str
    already_existed: bool = False
    error_summary: Optional[str] = None
    creator_name: Optional[str] = None
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    created_at: datetime


class CampaignProgressDetailResponse(BaseModel):
    campaign: CampaignSummaryResponse
    recipients: List[CampaignRecipientReportItem]


# --- TEMPLATE SCHEMAS ---
class MessageTemplateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    template_name: str
    meta_template_id: Optional[str] = None
    category: str
    language: str
    header_type: Optional[str] = "NONE"
    header_text: Optional[str] = None
    body_text: str
    footer_text: Optional[str] = None
    variables: List[str] = []
    components_json: Optional[Any] = None
    approval_status: str
    is_active: bool
    created_at: datetime


class MessageTemplateUpdate(BaseModel):
    meta_template_id: Optional[str] = None
    language: Optional[str] = None
    body_text: Optional[str] = None
    approval_status: Optional[str] = None
    is_active: Optional[bool] = None


class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    recipient_role: str
    title: str
    message: str
    category: str
    is_read: bool
    link: Optional[str] = None
    created_at: datetime


# --- CATEGORY & CUSTOMER CRM SCHEMAS ---
class CategoryCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = Field(None, max_length=500)
    color: Optional[str] = Field("blue", max_length=40)


class CategoryUpdateRequest(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=150)
    description: Optional[str] = Field(None, max_length=500)
    color: Optional[str] = Field(None, max_length=40)


class CustomerCreateRequest(BaseModel):
    customer_name: str = Field(..., min_length=1, max_length=255)
    mobile: str = Field(..., min_length=6, max_length=50)
    business_name: Optional[str] = Field(None, max_length=255)
    city: Optional[str] = Field(None, max_length=120)
    notes: Optional[str] = Field(None, max_length=2000)
    category_ids: List[int] = []
    marketing_opt_in: bool = True
    opt_in_source: Optional[str] = Field(None, max_length=100)


class CustomerUpdateRequest(BaseModel):
    customer_name: Optional[str] = Field(None, min_length=1, max_length=255)
    mobile: Optional[str] = Field(None, min_length=6, max_length=50)
    business_name: Optional[str] = Field(None, max_length=255)
    city: Optional[str] = Field(None, max_length=120)
    notes: Optional[str] = Field(None, max_length=2000)
    category_ids: Optional[List[int]] = None
    marketing_opt_in: Optional[bool] = None
    opt_in_source: Optional[str] = Field(None, max_length=100)


class BulkAssignCategoriesRequest(BaseModel):
    category_ids: List[int] = []
    mode: str = Field("add", pattern="^(add|replace)$")
    customer_ids: Optional[List[int]] = None
    batch_day: Optional[str] = None
    uncategorized_only: bool = False


# --- WHATSAPP INBOX SCHEMAS ---
class InboxReplyRequest(BaseModel):
    message_text: str = Field(..., min_length=1, max_length=4096)


class InboxTemplateSendRequest(BaseModel):
    template_id: int
    template_params: Optional[List[str]] = None
    header_image_url: Optional[str] = None
    media_id: Optional[int] = None
    message_text: Optional[str] = None


class SimulateIncomingRequest(BaseModel):
    phone_number: str = Field(..., min_length=8, max_length=30)
    profile_name: Optional[str] = None
    message_type: str = "text"
    message_text: Optional[str] = "Hello, please share latest catalog rates."
    timestamp_offset_seconds: int = 0
