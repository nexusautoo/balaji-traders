export type UserRole = 'SUPER_ADMIN' | 'BUSINESS_OWNER';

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

export interface Customer {
  id: number;
  customer_code: string;
  customer_name: string;
  ledger_name?: string;
  mobile: string;
  normalized_phone: string;
  address?: string;
  email?: string;
  whatsapp_opt_in: boolean;
  opt_out: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  total_invoices: number;
  total_outstanding: number;
  created_at: string;
  updated_at: string;
}

export interface CustomerDetailResponse extends Customer {
  invoices: Invoice[];
  messages: WhatsAppMessage[];
}

export interface Invoice {
  id: number;
  invoice_number: string;
  customer_id: number;
  customer_name?: string;
  customer_mobile?: string;
  invoice_date: string;
  due_date?: string;
  invoice_amount: number;
  received_amount: number;
  outstanding_amount: number;
  status: 'PENDING' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
  tally_guid?: string;
  notes?: string;
  created_at: string;
}

export interface TallyImport {
  id: number;
  filename: string;
  file_type: string;
  file_size?: number;
  total_rows: number;
  imported_rows: number;
  updated_rows: number;
  skipped_rows: number;
  error_count: number;
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'PROCESSING';
  error_report?: any;
  created_at: string;
}

export interface TallyPreviewData {
  filename: string;
  file_type: string;
  sheets: string[];
  selected_sheet: string;
  total_preview_rows: number;
  columns: string[];
  preview_data: Record<string, any>[];
  suggested_mapping: Record<string, string>;
}

export interface WhatsAppMessage {
  id: number;
  customer_id: number;
  customer_name?: string;
  phone_number: string;
  message_type: 'STATEMENT' | 'PROMOTION' | 'FESTIVAL' | 'SYSTEM';
  template_id?: number;
  campaign_id?: number;
  festival_id?: number;
  content_preview: string;
  whatsapp_message_id?: string;
  status: 'QUEUED' | 'SENDING' | 'SUBMITTED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'CANCELLED' | 'SKIPPED';
  failure_reason?: string;
  retry_count: number;
  scheduled_at?: string;
  sent_at?: string;
  delivered_at?: string;
  created_at: string;
}

export interface MessageTemplate {
  id: number;
  template_name: string;
  meta_template_id?: string;
  category: string;
  language: string;
  header_text?: string;
  body_text: string;
  footer_text?: string;
  variables: string[];
  approval_status: 'APPROVED' | 'PENDING' | 'REJECTED';
  is_active: boolean;
  created_at: string;
}

export interface Campaign {
  id: number;
  name: string;
  description?: string;
  template_id: number;
  template_name?: string;
  audience_type: string;
  target_count: number;
  sent_count: number;
  delivered_count: number;
  failed_count: number;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'QUEUED' | 'SENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  created_by_id: number;
  creator_name?: string;
  approved_by_id?: number;
  created_at: string;
}

export interface CampaignGrantItem {
  id: number;
  extra: number;
  amount_charged: number;
  notes?: string;
  created_at: string;
}

export interface CampaignUsage {
  month: string;
  used: number;
  allowed: number;
  base_allowed?: number;
  extra_granted?: number;
  remaining: number;
  can_create_free: boolean;
  grants?: CampaignGrantItem[];
}

export interface FestivalGreeting {
  id: number;
  name: string;
  description?: string;
  festival_date: string;
  scheduled_time: string;
  template_id: number;
  template_name?: string;
  audience_type: string;
  is_active: boolean;
  status: 'SCHEDULED' | 'PROCESSING' | 'COMPLETED' | 'CANCELLED';
  sent_count: number;
  delivered_count: number;
  failed_count: number;
  created_at: string;
}

export interface AutomationJob {
  id: number;
  job_name: string;
  job_type: string;
  scheduled_at: string;
  started_at?: string;
  completed_at?: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'PARTIAL' | 'PAUSED';
  total_targets: number;
  success_count: number;
  fail_count: number;
  error_details?: string;
  created_at: string;
}

export interface BillingRecord {
  id: number;
  billing_cycle_month: string;
  setup_fee: number;
  monthly_subscription: number;
  onsite_visits_count: number;
  onsite_visit_charges: number;
  additional_campaigns_count: number;
  additional_campaign_charges: number;
  extra_usage_charges: number;
  total_amount: number;
  paid_amount: number;
  payment_status: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'WAIVED';
  payment_date?: string;
  notes?: string;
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

export interface AuditLog {
  id: number;
  user_id?: number;
  user_name: string;
  action: string;
  entity_type?: string;
  entity_id?: string;
  details?: any;
  ip_address?: string;
  created_at: string;
}

export interface AdminAnalytics {
  total_customers: number;
  active_customers: number;
  customers_with_outstanding: number;
  total_outstanding_amount: number;
  total_invoices: number;
  last_tally_import_date?: string;
  is_data_stale: boolean;
  data_freshness_days: number;
  next_monday_execution: string;
  messages_sent_this_month: number;
  messages_delivered_this_month: number;
  messages_failed_this_month: number;
  delivery_rate_percent: number;
  campaigns_used_this_month: number;
  campaigns_allowed_this_month: number;
  campaigns_remaining_this_month: number;
  whatsapp_provider_status: string;
  scheduler_status: string;
  pending_jobs_count: number;
  failed_jobs_count: number;
  monthly_message_volume: { date: string; sent: number; delivered: number }[];
  outstanding_distribution: { range: string; count: number }[];
}

export interface OwnerAnalytics {
  total_customers: number;
  total_outstanding_amount: number;
  pending_customers_count: number;
  pending_invoices_count: number;
  last_tally_import_date?: string;
  is_data_stale: boolean;
  next_monday_execution: string;
  messages_sent_this_month: number;
  messages_delivered_this_month: number;
  messages_failed_this_month: number;
  campaigns_used_this_month: number;
  campaigns_allowed_this_month: number;
  campaigns_remaining_this_month: number;
  upcoming_greetings_count: number;
  recent_statements: {
    id: number;
    customer_name: string;
    phone: string;
    status: string;
    sent_at: string;
  }[];
}
