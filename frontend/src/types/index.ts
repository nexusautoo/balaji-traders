export type UserRole = 'SUPER_ADMIN' | 'BUSINESS_OWNER';

export type BatchDay = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY';
export type BatchTabDay = BatchDay | 'UNASSIGNED' | 'ISSUES';

export interface User {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  last_login_at?: string;
  created_at: string;
}

export interface BatchLatestCampaignSummary {
  id: number;
  name: string;
  status: string;
  message_text: string;
  has_image: boolean;
  total_recipients: number;
  submitted_count: number;
  sent_count: number;
  delivered_count: number;
  read_count: number;
  failed_count: number;
  pending_count: number;
  week_key?: string;
  created_at: string;
}

export interface BatchSampleRecipient {
  batch_position: number;
  global_position?: number;
  customer_name: string;
  normalized_phone: string;
  validation_status: 'VALID' | 'DUPLICATE' | 'INVALID_PHONE' | 'OPTED_OUT';
}

export interface BatchCard {
  batch_day: BatchDay;
  batch_number: number;
  customer_range: string;
  global_start?: number;
  global_end?: number;
  total_customers: number;
  valid_customers: number;
  duplicate_customers?: number;
  invalid_customers: number;
  opted_out_customers: number;
  first_customer_name?: string | null;
  last_customer_name?: string | null;
  sample_recipients?: BatchSampleRecipient[];
  sent_this_week: boolean;
  latest_campaign?: BatchLatestCampaignSummary | null;
}

export interface BatchesOverviewResponse {
  current_week_key: string;
  monthly_sent_count?: number;
  monthly_quota_limit?: number;
  monthly_billing_month?: string;
  total_customers_in_db: number;
  unassigned_customers: number;
  total_duplicate_customers?: number;
  total_invalid_customers?: number;
  batches: BatchCard[];
}

export interface BatchRecipientItem {
  id: number;
  batch_day?: string;
  batch_position: number;
  global_position?: number;
  customer_code: string;
  customer_name: string;
  original_mobile: string;
  normalized_phone: string;
  is_phone_valid: boolean;
  whatsapp_opt_in: boolean;
  opt_out: boolean;
  is_eligible: boolean;
  validation_status: 'VALID' | 'DUPLICATE' | 'INVALID_PHONE' | 'OPTED_OUT';
  duplicate_reason?: string | null;
}

export interface BatchRecipientsResponse {
  batch_day: BatchTabDay;
  total_customers: number;
  valid_customers: number;
  duplicate_customers?: number;
  invalid_customers: number;
  opted_out_customers: number;
  sent_this_week: boolean;
  this_week_campaign_names: string[];
  recipients: BatchRecipientItem[];
}

export interface MediaUploadResponse {
  media_id: number;
  filename: string;
  content_type: string;
  size_bytes: number;
  preview_url: string;
}

export interface CampaignReadiness {
  requested_provider: string;
  effective_provider: 'mock' | 'meta' | 'worker';
  meta_token_configured: boolean;
  phone_number_id_configured: boolean;
  waba_id_configured?: boolean;
  text_template_name: string;
  text_template_approved: boolean;
  image_template_name: string;
  image_template_approved: boolean;
  template_language: string;
  can_send: boolean;
  blockers: string[];
  warnings: string[];
}

export interface CampaignSummary {
  id: number;
  name: string;
  batch_day: string;
  message_text: string;
  template_name?: string;
  media_id?: number | null;
  image_filename?: string | null;
  image_preview_url?: string | null;
  week_key?: string;
  target_count: number;
  excluded_count?: number;
  submitted_count: number;
  sent_count: number;
  delivered_count: number;
  read_count: number;
  failed_count: number;
  pending_count: number;
  progress_percent: number;
  status: string;
  already_existed?: boolean;
  error_summary?: string | null;
  creator_name?: string;
  started_at?: string;
  completed_at?: string;
  created_at: string;
}

export interface CampaignRecipientReportItem {
  id: number;
  customer_id: number;
  customer_name: string;
  original_mobile?: string;
  phone_number: string;
  status: 'QUEUED' | 'SENDING' | 'SUBMITTED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'SKIPPED';
  whatsapp_message_id?: string | null;
  error_code?: string | null;
  failure_reason?: string | null;
  retry_count: number;
  last_retry_at?: string | null;
  sent_at?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
  updated_at: string;
}

export interface CampaignProgressDetail {
  campaign: CampaignSummary;
  recipients: CampaignRecipientReportItem[];
}

export interface MessageTemplate {
  id: number;
  template_name: string;
  meta_template_id?: string | null;
  category: string;
  language: string;
  header_type?: string;
  header_text?: string | null;
  body_text: string;
  footer_text?: string | null;
  variables: string[];
  approval_status: 'APPROVED' | 'PENDING' | 'REJECTED';
  is_active: boolean;
  created_at: string;
}

export interface SystemNotification {
  id: number;
  recipient_role: string;
  title: string;
  message: string;
  category: string;
  is_read: boolean;
  link?: string;
  created_at: string;
}
