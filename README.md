# 🚀 BALAJI TRADERS – MANUAL 6-DAY WHATSAPP CAMPAIGN PLATFORM
### Developed & Managed by NEXUS SOLUTIONS (Hyderabad, Telangana)
**Client:** Balaji Traders &bull; **Business Owner:** Mukesh Kanodia  
**Technology Lead & Developer:** P. Vishruth (Nexus Solutions)

---

## 📖 What Changed & How the New System Works

The platform has been streamlined into a **100% manual, button-based WhatsApp Promotional Campaign System**. There is **no automatic or time-based scheduling** — messages are sent **only** when you compose a campaign and press the **SEND** button.

### 💡 Core Workflow
1. **900 Customers Divided Permanently into 6 Weekday Batches (150 Each):**
   - **Monday – Batch 1:** Customers 1 to 150
   - **Tuesday – Batch 2:** Customers 151 to 300
   - **Wednesday – Batch 3:** Customers 301 to 450
   - **Thursday – Batch 4:** Customers 451 to 600
   - **Friday – Batch 5:** Customers 601 to 750
   - **Saturday – Batch 6:** Customers 751 to 900
   - *Multi-number handling:* Whenever a customer record contains 2 or more phone numbers, only the **first phone number** is extracted and normalized (`91XXXXXXXXXX`) without losing original customer data.
2. **6-Card Dashboard:**
   - Displays each weekday batch card (`MONDAY – 150 CUSTOMERS` through `SATURDAY – 150 CUSTOMERS`) with total customers, submitted/delivered/failed counts from the latest campaign, and a **`SELECT / SEND CAMPAIGN`** button.
3. **Message Composer + Optional Image Upload:**
   - Select day (`Monday`–`Saturday`).
   - Type your custom promotional message.
   - Optionally upload a promotional image (`JPG`, `JPEG`, or `PNG`, max 5 MB).
   - Preview the exact WhatsApp message + image header before sending.
   - View the selected day's 150 customers and phone validation statuses (`VALID`, `INVALID PHONE`, `OPTED OUT`).
   - Press **`SEND TO 150 CUSTOMERS`** (prompts confirmation if that batch was already sent a campaign during the current week).
4. **Live Progress, Delivery Webhooks & Failed Retry:**
   - Tracks individual recipient results (`QUEUED` &rarr; `SUBMITTED` &rarr; `SENT` &rarr; `DELIVERED` &rarr; `READ` / `FAILED` / `SKIPPED`).
   - **Retry Eligible Failed** button retries only eligible failed recipients without ever resending to customers who already received the campaign.

---

## ⚡ Quick Start (Local Development & Testing)

### Option A: 1-Click Windows Launcher
Double-click **`start_all.bat`** in the project root, then open **`http://127.0.0.1:8000`**.

### Option B: Manual Terminal Commands
**1. Start Backend (FastAPI):**
```powershell
cd backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

**2. Import Customer Excel (Local SQLite Testing):**
```powershell
python scripts/import_balaji_customers.py "C:\Users\VISHRUTH\Desktop\balajidata.xlsx"
```

**3. Start Frontend (Vite Dev Server):**
```powershell
cd frontend
npm.cmd run dev
```
Open **`http://localhost:5173`** in your browser.

---

## 🔑 Login Credentials (Preserved)

| Role | Username | Default Password | Access Scope |
| :--- | :--- | :--- | :--- |
| **Super Admin** | `nexus_admin` | `AdminPassword@2026` | 6-Day Batches, Compose & Send, Live Progress & Retry, Campaign History, Customer Batches Import, Meta API Setup & Single-Phone Test |
| **Business Owner** | `balaji_owner` | `BalajiOwner@2026` | **Read-Only Portal**: View 6-Day Task Completion (`Task Done`/`Pending`), Delivery Reports & Campaign History (cannot send messages) |

*(Change default passwords in production via Settings or environment variables.)*

---

## 📱 Going Live Tomorrow With Meta WhatsApp Cloud API (No Code Changes Needed)

The official **Meta WhatsApp Business Cloud API** (`MetaWhatsAppCloudProvider`) is already active in the codebase. Pre-Launch Test Mode (`mock`) only prevents accidental sends before you receive Balaji Traders' credentials.

When you receive the client's WhatsApp details tomorrow, you can enter them **directly in the Super Admin Portal (`WhatsApp & Admin`)** OR in Render Environment Variables:

1. **Enter Meta Credentials in Super Admin &rarr; `WhatsApp & Admin` (or Render Env):**
   - `Phone Number ID` (`WHATSAPP_PHONE_NUMBER_ID`)
   - `WhatsApp Business Account (WABA) ID` (`WHATSAPP_ACCOUNT_ID`)
   - `Meta System User Access Token` (`WHATSAPP_API_TOKEN`, stored write-only on the server)
   - `Meta App Secret` (`WHATSAPP_APP_SECRET`, for webhook signature security)
   - Switch **Active Messaging Mode** to **LIVE META WHATSAPP CLOUD API**.
   - Click **Verify Meta Connection (Free)** to confirm Graph API connectivity.
2. **Create & Approve the 2 Single-Billing Marketing Templates in Meta WhatsApp Manager:**
   - **Text-only template** (`balaji_promo_text`, Category: `MARKETING`, Language: `en`):
     - Header: None
     - Body: `Hello {{1}}, {{2}} Regards, BALAJI TRADERS`
     - Footer: `Reply STOP to unsubscribe`
   - **Image + Text single message template** (`balaji_promo_image`, Category: `MARKETING`, Language: `en`):
     - Header: **Media &rarr; Image**
     - Body: `Hello {{1}}, {{2}} Regards, BALAJI TRADERS` *(sends image + text in **1 single API call** so you pay 1 message fee per customer, not 2)*
     - Footer: `Reply STOP to unsubscribe`
   - Click **Sync Meta Templates** in `WhatsApp & Admin` to pull `APPROVED` status straight from Meta.
3. **Configure Meta Webhook URL:**
   - Callback URL: `https://balaji-traders-cr2r.onrender.com/api/webhooks/whatsapp`
   - Verify Token: `nexus_balaji_verify_token_2026` (or your `WHATSAPP_WEBHOOK_VERIFY_TOKEN`)
   - Subscribe to `messages` so `sent`, `delivered`, `read`, `failed`, and `STOP` opt-outs update automatically.

---

## 🧪 Safe Testing Before Sending to All 150 Live Customers

1. **Before Adding Meta Token (Pre-Launch Test Mode):**
   - Verify **Monday–Saturday** show **150 customers each** on the dashboard cards (click **View 150 Data** on any card, or upload `balajidata.xlsx` if the remote PostgreSQL DB is empty).
   - Open `MONDAY` in **Compose & Send** to verify customer names auto-fill in the `< Prev` / `Next >` Preview Stepper.
2. **After Adding Live Meta Credentials Tomorrow:**
   - In **WhatsApp & Admin**, click **Verify Meta Connection (Free)**.
   - Use **Safe 1-Phone Live Test** to send **1 single WhatsApp message** to your own number first before pressing **SEND TO 150 CUSTOMERS**.
2. **Run Automated Backend Tests & Frontend Build:**
   ```powershell
   cd backend
   python -m pytest -v

   cd ..\frontend
   npm.cmd run build
   ```

---

## 📁 Project Architecture (Simplified)

```text
Balaji-Traders/
├── backend/
│   ├── app/
│   │   ├── main.py                         # FastAPI app (no automatic scheduler)
│   │   ├── database.py                     # PostgreSQL / SQLite + safe column migrations
│   │   ├── init_db.py                      # Preserves admins, seeds templates, assigns 6x150 batches
│   │   ├── runtime_config.py               # Meta Cloud API & Marketing template readiness checks
│   │   ├── integrations/whatsapp_provider.py # First-phone normalizer, Meta Media & Template API + Mock
│   │   ├── models/models.py                # Customer (batch_day), Campaign, CampaignMedia, WhatsAppMessage
│   │   ├── routers/                        # auth, batches, campaigns, templates, settings, webhooks, notifications
│   │   └── services/                       # batch_service.py, campaign_service.py
│   └── tests/                              # Pytest suite (auth, 6x150 batches, manual send, webhooks, retry)
├── frontend/
│   └── src/
│       ├── pages/BatchDashboard.tsx        # 6 weekday cards (Monday–Saturday)
│       ├── pages/CampaignComposer.tsx      # Composer + Image Upload + Preview + Recipient Summary
│       ├── pages/CampaignProgressView.tsx  # Live progress, delivery counts, failed retry
│       ├── pages/CampaignHistoryView.tsx   # Past campaigns & reports
│       ├── pages/admin/CustomersView.tsx   # Batch viewer & Excel/CSV import
│       └── pages/admin/SettingsView.tsx    # Meta API, template approvals & password management
└── scripts/import_balaji_customers.py      # Import customer Excel/CSV locally into 6x150 batches
```
