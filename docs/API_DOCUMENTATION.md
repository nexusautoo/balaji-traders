# REST API DOCUMENTATION
## BALAJI TRADERS – WHATSAPP BUSINESS AUTOMATION PLATFORM

Interactive Swagger documentation is served automatically at:  
👉 **`http://127.0.0.1:8000/docs`**  
👉 **`http://127.0.0.1:8000/redoc`**

### Summary of Endpoint Groups

| Group | Method | Path | Description | Access |
| :--- | :--- | :--- | :--- | :--- |
| **Auth** | POST | `/api/auth/login` | Login with username & password, returns JWT token | Public |
| | GET | `/api/auth/me` | Returns current logged in user profile | Authenticated |
| | POST | `/api/auth/change-password` | Updates user password | Authenticated |
| **Customers** | GET | `/api/customers` | Search, filter, and paginate customers | Authenticated |
| | GET | `/api/customers/{id}` | Customer details with itemized invoices & messages | Authenticated |
| | POST | `/api/customers` | Create new customer party | Authenticated |
| | PUT | `/api/customers/{id}` | Update customer details or opt-out status | Authenticated |
| **Invoices** | GET | `/api/invoices` | List invoices with status & customer filters | Authenticated |
| | POST | `/api/invoices` | Create invoice voucher | Authenticated |
| **Tally** | POST | `/api/tally/preview` | Upload Excel/CSV, auto-suggest column mapping | Authenticated |
| | POST | `/api/tally/confirm` | Execute database sync transaction | Authenticated |
| | GET | `/api/tally/history` | List past Tally imports | Authenticated |
| **Messages** | GET | `/api/messages` | View individual WhatsApp message audit log | Authenticated |
| | POST | `/api/messages/send-statement` | Dispatch statement to a single party on-demand | Authenticated |
| **Campaigns** | GET | `/api/campaigns` | List promotional campaigns | Authenticated |
| | GET | `/api/campaigns/usage` | Check 2-campaign monthly allowance status | Authenticated |
| | POST | `/api/campaigns` | Create promotional campaign | Authenticated |
| | POST | `/api/campaigns/{id}/approve` | Approve campaign for dispatch | Super Admin |
| | POST | `/api/campaigns/{id}/dispatch` | Execute campaign broadcast | Authenticated |
| **Festivals** | GET | `/api/festivals` | List scheduled festival greetings | Authenticated |
| | POST | `/api/festivals` | Schedule new greeting occasion | Authenticated |
| | POST | `/api/festivals/{id}/dispatch` | Manually dispatch greeting | Authenticated |
| **Templates** | GET | `/api/templates` | List Meta approved templates | Authenticated |
| | POST | `/api/templates` | Register new template record | Super Admin |
| **Automation** | GET | `/api/automation/status` | Check scheduler status, next run, data freshness | Authenticated |
| | POST | `/api/automation/trigger-monday` | Trigger Monday statements (dry_run or force) | Authenticated |
| | GET | `/api/automation/jobs` | View job execution logs | Authenticated |
| **Analytics** | GET | `/api/analytics/admin` | Comprehensive admin metrics & chart series | Super Admin |
| | GET | `/api/analytics/owner` | Owner receivables overview & delivery metrics | Authenticated |
| **Billing** | GET | `/api/billing` | View monthly billing records | Authenticated |
| | GET | `/api/billing/config` | View commercial contract rates | Authenticated |
| | PUT | `/api/billing/{id}` | Record payment received & adjust visit counts | Super Admin |
| **Settings** | GET | `/api/settings` | Read system settings | Authenticated |
| | PUT | `/api/settings` | Update WhatsApp provider & execution times | Super Admin |
| **Audit** | GET | `/api/audit` | View immutable audit trail | Super Admin |
| **Webhooks** | GET | `/api/webhooks/whatsapp` | Meta webhook verification challenge | Public |
| | POST | `/api/webhooks/whatsapp` | Meta delivery status event receiver | Public |
