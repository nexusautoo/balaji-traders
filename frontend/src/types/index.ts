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
  meta_app_secret_configured?: boolean;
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
  targeting_mode?: string;
  category_ids?: number[];
  category_name?: string | null;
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
  components_json?: any;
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

export interface CustomerCategoryTag {
  id: number;
  name: string;
  slug?: string;
  color: string;
}

export interface CustomerCategory {
  id: number;
  name: string;
  slug: string;
  description?: string | null;
  color: string;
  is_default: boolean;
  created_by_role?: string | null;
  customer_count: number;
  opted_in_count: number;
  created_at: string;
  updated_at?: string | null;
}

export interface CategoriesListResponse {
  categories: CustomerCategory[];
  total_categories: number;
  uncategorized_count: number;
  total_customers: number;
}

export interface CustomerCRMItem {
  id: number;
  customer_code: string;
  customer_name: string;
  business_name?: string | null;
  city?: string | null;
  mobile: string;
  normalized_phone: string;
  is_phone_valid: boolean;
  notes?: string | null;
  marketing_opt_in: boolean;
  whatsapp_opt_in: boolean;
  opt_out: boolean;
  opt_in_source?: string | null;
  opt_in_timestamp?: string | null;
  last_contact_at?: string | null;
  created_by_role: string;
  added_by_balaji: boolean;
  whatsapp_profile_name?: string | null;
  batch_day: string;
  batch_position?: number | null;
  categories: CustomerCategoryTag[];
  category_ids: number[];
  created_at: string;
  updated_at?: string | null;
}

export interface CustomersListResponse {
  items: CustomerCRMItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  summary: {
    total_customers: number;
    uncategorized_count: number;
    balaji_added_count: number;
    opted_in_count: number;
    opted_out_count: number;
  };
}

export interface InboxConversationSummary {
  id: number;
  customer_id?: number | null;
  customer_name: string;
  phone_number: string;
  whatsapp_profile_name?: string | null;
  categories: CustomerCategoryTag[];
  marketing_opt_in: boolean;
  last_message_preview: string;
  last_message_type: string;
  last_message_direction?: 'INCOMING' | 'OUTGOING' | null;
  last_message_at?: string | null;
  unread_count: number;
  is_window_open: boolean;
  window_status: 'OPEN' | 'EXPIRED';
  last_incoming_meta_ts?: number | null;
  last_incoming_at?: string | null;
  window_expires_unix?: number | null;
  window_expires_at?: string | null;
  remaining_seconds: number;
}

export interface InboxConversationsResponse {
  conversations: InboxConversationSummary[];
  total_conversations: number;
  total_unread: number;
  active_window_count: number;
  expired_window_count: number;
}

export interface InboxTimelineMessage {
  uid: string;
  id: number;
  direction: 'INCOMING' | 'OUTGOING';
  source: 'CUSTOMER_REPLY' | 'MANUAL_REPLY' | 'INBOX_TEMPLATE' | 'CAMPAIGN' | 'APP_ECHO';
  message_type: string;
  content: string;
  caption?: string | null;
  media_id?: string | null;
  media_mime_type?: string | null;
  media_filename?: string | null;
  media_proxy_url?: string | null;
  interactive_payload?: any;
  wamid?: string | null;
  status: string;
  meta_timestamp?: number | null;
  timestamp: string;
  sent_at?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
  failed_at?: string | null;
  failure_reason?: string | null;
  campaign_name?: string | null;
  template_name?: string | null;
}

export interface InboxThreadResponse {
  conversation: Omit<InboxConversationSummary, 'last_message_preview' | 'last_message_type' | 'last_message_direction' | 'last_message_at'>;
  messages: InboxTimelineMessage[];
}

export interface ApprovedInboxTemplate {
  id: number;
  template_name: string;
  category: string;
  language: string;
  header_type: string;
  header_text?: string | null;
  body_text: string;
  footer_text?: string | null;
  expected_body_count: number;
  body_placeholders: number[];
  approval_status: string;
}

export interface CampaignRecipientPreviewItem {
  id: number;
  customer_name: string;
  business_name?: string | null;
  city?: string | null;
  mobile: string;
  normalized_phone: string;
  marketing_opt_in: boolean;
  is_phone_valid: boolean;
  is_eligible: boolean;
  validation_status: 'VALID' | 'DUPLICATE' | 'INVALID_PHONE' | 'OPTED_OUT';
  duplicate_reason?: string | null;
  added_by_balaji: boolean;
  created_by_role: string;
  categories: CustomerCategoryTag[];
  batch_day: string;
}

export interface CampaignPreviewResponse {
  targeting_mode: 'CATEGORY' | 'ALL_OPTED_IN' | 'BATCH';
  category_ids: number[];
  category_names: string[];
  total_matched: number;
  eligible_count: number;
  duplicate_count: number;
  opted_out_count: number;
  invalid_count: number;
  recipients: CampaignRecipientPreviewItem[];
}

export type ReportStatusTab = 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'ALL';

export interface MessageReportRow {
  id: number;
  customer_id?: number | null;
  customer_name: string;
  phone_number: string;
  message_content: string;
  template_name?: string | null;
  campaign_id?: number | null;
  campaign_name: string;
  category_name?: string | null;
  message_type: string;
  wamid: string;
  raw_status: string;
  status: string;
  failure_code?: string | null;
  failure_reason: string;
  sent_at?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
  failed_at?: string | null;
  timestamp: string;
}

export interface MessageReportsResponse {
  items: MessageReportRow[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  tab_counts: Record<ReportStatusTab, number>;
  failure_breakdown?: Array<{ reason: string; count: number }>;
  status_tab: ReportStatusTab;
}

export interface DashboardSummaryKPIs {
  total_customers: number;
  total_incoming_messages: number;
  unread_messages: number;
  active_24h_windows: number;
  expired_24h_windows: number;
  total_messages_sent: number;
  sent_only_count: number;
  delivered_messages: number;
  delivered_cumulative: number;
  read_messages: number;
  failed_messages: number;
  superseded_failed_messages?: number;
  all_time_failed_messages?: number;
  excluded_campaign_count?: number;
  balaji_added_customers: number;
}

export interface PortalReadonlySettings {
  client_name: string;
  client_owner: string;
  vendor_name: string;
  vendor_contact: string;
  requested_provider: string;
  effective_provider: string;
  meta_configured: boolean;
  meta_app_secret_configured?: boolean;
  webhook_path: string;
  last_webhook_at?: string | null;
  last_webhook_status?: number | null;
  last_webhook_summary?: string | null;
  text_template_name: string;
  image_template_name: string;
  template_language: string;
  text_template_approved: boolean;
  image_template_approved: boolean;
}

export interface WebhookEventLogItem {
  id: number;
  http_status: number;
  signature_valid?: boolean | null;
  messages_count: number;
  statuses_count: number;
  event_summary?: string | null;
  error_detail?: string | null;
  received_at: string;
}