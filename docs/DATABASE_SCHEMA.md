# DATABASE SCHEMA SPECIFICATION
## BALAJI TRADERS – WHATSAPP BUSINESS AUTOMATION SYSTEM

All financial amounts use `Numeric(12, 2)` precision to guarantee zero floating point rounding errors.

### 1. `users` Table
Stores authenticated operators.
- `id` (INTEGER, Primary Key)
- `username` (VARCHAR(100), Unique, Indexed)
- `email` (VARCHAR(255), Unique, Indexed)
- `hashed_password` (VARCHAR(255), Bcrypt hash)
- `full_name` (VARCHAR(255))
- `role` (VARCHAR(50), 'SUPER_ADMIN' | 'BUSINESS_OWNER')
- `is_active` (BOOLEAN, default True)
- `last_login_at` (TIMESTAMP, nullable)
- `created_at` (TIMESTAMP)
- `updated_at` (TIMESTAMP)

### 2. `customers` Table
Customer master party directory (scalable to 10,000+ parties).
- `id` (INTEGER, Primary Key)
- `customer_code` (VARCHAR(100), Unique, Indexed - Tally Ledger ID)
- `customer_name` (VARCHAR(255), Indexed)
- `ledger_name` (VARCHAR(255))
- `mobile` (VARCHAR(50), Indexed)
- `normalized_phone` (VARCHAR(50), Indexed - E.164 without '+', e.g. 919876543210)
- `address` (TEXT)
- `email` (VARCHAR(255))
- `whatsapp_opt_in` (BOOLEAN, default True)
- `opt_out` (BOOLEAN, default False)
- `status` (VARCHAR(50), 'ACTIVE' | 'INACTIVE')
- `created_at`, `updated_at` (TIMESTAMP)

### 3. `invoices` Table
Vouchers and bill tracking imported from Tally.
- `id` (INTEGER, Primary Key)
- `invoice_number` (VARCHAR(100), Unique, Indexed)
- `customer_id` (INTEGER, Foreign Key &rarr; customers.id)
- `invoice_date` (TIMESTAMP)
- `due_date` (TIMESTAMP, nullable)
- `invoice_amount` (NUMERIC(12, 2))
- `received_amount` (NUMERIC(12, 2))
- `outstanding_amount` (NUMERIC(12, 2))
- `status` (VARCHAR(50), 'PENDING' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED')
- `tally_guid` (VARCHAR(255), nullable)
- `notes` (TEXT, nullable)
- `created_at`, `updated_at` (TIMESTAMP)

### 4. `tally_imports` Table
Tracks every Excel / CSV upload and synchronisation job.
- `id` (INTEGER, Primary Key)
- `filename` (VARCHAR(255))
- `file_type` (VARCHAR(50), 'EXCEL' | 'CSV')
- `file_size` (INTEGER)
- `worksheet_name` (VARCHAR(100))
- `total_rows`, `imported_rows`, `updated_rows`, `skipped_rows`, `error_count` (INTEGER)
- `status` (VARCHAR(50), 'SUCCESS' | 'PARTIAL' | 'FAILED')
- `error_report` (JSON, stores row-by-row error logs)
- `imported_by_id` (INTEGER, Foreign Key &rarr; users.id)
- `created_at` (TIMESTAMP)

### 5. `message_templates` Table
Approved WhatsApp templates.
- `id` (INTEGER, Primary Key)
- `template_name` (VARCHAR(100), Unique)
- `meta_template_id` (VARCHAR(100))
- `category` (VARCHAR(50), 'UTILITY' | 'MARKETING')
- `language` (VARCHAR(20), default 'en_US')
- `header_text` (VARCHAR(255))
- `body_text` (TEXT)
- `footer_text` (VARCHAR(255))
- `variables` (JSON list of string variable names)
- `approval_status` (VARCHAR(50), 'APPROVED' | 'PENDING' | 'REJECTED')
- `is_active` (BOOLEAN)
- `created_at`, `updated_at` (TIMESTAMP)

### 6. `whatsapp_messages` Table
Individual WhatsApp message audit log.
- `id` (INTEGER, Primary Key)
- `customer_id` (INTEGER, Foreign Key &rarr; customers.id)
- `phone_number` (VARCHAR(50))
- `message_type` (VARCHAR(50), 'STATEMENT' | 'PROMOTION' | 'FESTIVAL' | 'SYSTEM')
- `template_id` (INTEGER, Foreign Key &rarr; message_templates.id)
- `campaign_id` (INTEGER, Foreign Key &rarr; campaigns.id, nullable)
- `festival_id` (INTEGER, Foreign Key &rarr; festival_greetings.id, nullable)
- `content_preview` (TEXT)
- `whatsapp_message_id` (VARCHAR(100), Indexed - Meta wamid)
- `status` (VARCHAR(50), 'QUEUED' | 'SENDING' | 'SUBMITTED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'CANCELLED' | 'SKIPPED')
- `failure_reason` (TEXT)
- `retry_count` (INTEGER, default 0)
- `scheduled_at`, `sent_at`, `delivered_at`, `created_at` (TIMESTAMP)

### 7. `campaigns` Table
Monthly promotional campaigns.
- `id` (INTEGER, Primary Key)
- `name` (VARCHAR(255))
- `description` (TEXT)
- `template_id` (INTEGER, Foreign Key &rarr; message_templates.id)
- `audience_type` (VARCHAR(50), 'ALL' | 'OUTSTANDING_ONLY' | 'ZERO_BALANCE_ONLY' | 'CUSTOM')
- `target_count`, `sent_count`, `delivered_count`, `failed_count` (INTEGER)
- `status` (VARCHAR(50), 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'QUEUED' | 'SENDING' | 'COMPLETED' | 'FAILED')
- `created_by_id`, `approved_by_id` (INTEGER, Foreign Keys &rarr; users.id)
- `created_at`, `updated_at` (TIMESTAMP)

### 8. `festival_greetings` Table
Festival greetings calendar.
- `id` (INTEGER, Primary Key)
- `name` (VARCHAR(255))
- `description` (TEXT)
- `festival_date` (TIMESTAMP)
- `scheduled_time` (VARCHAR(10), default '09:00')
- `template_id` (INTEGER, Foreign Key &rarr; message_templates.id)
- `audience_type` (VARCHAR(50))
- `is_active` (BOOLEAN)
- `status` (VARCHAR(50), 'SCHEDULED' | 'PROCESSING' | 'COMPLETED')
- `sent_count`, `delivered_count`, `failed_count` (INTEGER)
- `created_at`, `updated_at` (TIMESTAMP)

### 9. `automation_jobs` Table
Scheduler execution logs.
- `id` (INTEGER, Primary Key)
- `job_name` (VARCHAR(255))
- `job_type` (VARCHAR(50), 'WEEKLY_STATEMENT' | 'CAMPAIGN_DISPATCH' | 'FESTIVAL_DISPATCH')
- `scheduled_at`, `started_at`, `completed_at` (TIMESTAMP)
- `status` (VARCHAR(50), 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'PARTIAL')
- `total_targets`, `success_count`, `fail_count` (INTEGER)
- `error_details` (TEXT)
- `created_at` (TIMESTAMP)

### 10. `billing_records` Table
Tracks monthly commercial invoices, on-site support visits, and payments.
- `id` (INTEGER, Primary Key)
- `billing_cycle_month` (VARCHAR(7), Unique - 'YYYY-MM')
- `setup_fee` (NUMERIC(10, 2))
- `monthly_subscription` (NUMERIC(10, 2))
- `onsite_visits_count` (INTEGER)
- `onsite_visit_charges` (NUMERIC(10, 2))
- `additional_campaigns_count` (INTEGER)
- `additional_campaign_charges` (NUMERIC(10, 2))
- `extra_usage_charges` (NUMERIC(10, 2))
- `total_amount` (NUMERIC(10, 2))
- `paid_amount` (NUMERIC(10, 2))
- `payment_status` (VARCHAR(50), 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'WAIVED')
- `payment_date` (TIMESTAMP, nullable)
- `notes` (TEXT, nullable)
- `created_at`, `updated_at` (TIMESTAMP)

### 11. `system_notifications` Table
- `id`, `recipient_role`, `title`, `message`, `category`, `is_read`, `link`, `created_at`

### 12. `audit_logs` Table
- `id`, `user_id`, `user_name`, `action`, `entity_type`, `entity_id`, `details`, `ip_address`, `created_at`

### 13. `system_settings` Table
- `id`, `key` (Unique), `value`, `description`, `updated_at`
