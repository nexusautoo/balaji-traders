# 🚀 BALAJI TRADERS – WHATSAPP BUSINESS AUTOMATION PLATFORM
### Developed & Managed by NEXUS SOLUTIONS (Hyderabad, Telangana)
**Client:** Balaji Traders &bull; **Business Owner:** Mukesh Kanodia  
**Technology Lead & Developer:** P. Vishruth (Nexus Solutions)

---

## 📖 Welcome! What is this system and what does it do?

If you are a basic coder or even have **zero technical background**, don't worry! This guide is written so you can understand, run, and evaluate everything in **under 2 minutes**.

### 💡 The Big Picture
**Balaji Traders** is a wholesale and trading commercial enterprise located in Hyderabad. Like most Indian businesses, Balaji Traders manages its accounts in **Tally ERP 9 / TallyPrime**.

Before this platform:
- The owner or accountant had to manually check who owes money.
- They had to make manual phone calls or write individual WhatsApp messages to hundreds of customers.
- Mistakes happened, reminders were forgotten, and payments were delayed.

**Nexus Solutions created this automated SaaS platform to solve that completely:**
1. **One-Click Tally Sync**: Upload an Excel or CSV exported from Tally. The system automatically reads customer names, mobile numbers, voucher dates, and calculates who owes what.
2. **Automated Monday WhatsApp Statements**: Every Monday at 10:00 AM IST, the background engine automatically checks everyone with an outstanding balance (> ₹0) and sends a personalized, official WhatsApp statement showing their exact invoice breakdown. Zero-balance parties are excluded automatically.
3. **Promotional Campaigns**: The business owner (Mukesh Kanodia) can launch special wholesale discount broadcasts to his customers directly from the portal (2 included every month).
4. **Automated Festival Greetings**: Schedules greetings for festivals like Diwali, Sankranti, Ugadi, and New Year with festive warm wishes.
5. **Two Separate Dashboards**:
   - **Super Admin (Nexus Solutions)**: Full control over Tally imports, WhatsApp configuration, system settings, billing records, and audit logs.
   - **Business Owner (Mukesh Kanodia)**: Simple, clean dashboard showing total pending money, customer balances, message history, and campaign launcher. The owner cannot accidentally break settings or delete records.

---

## ⚡ Quick Start: How to Run in 1 Click

### Option A: Open Folder & Double-Click `start_all.bat`
In Windows File Explorer, open the `balaji-traders` project folder and double-click:
- **`start_all.bat`** — starts the platform and automatically opens **`http://127.0.0.1:8000`** in your browser.

---

### Option B: Running from PowerShell
```powershell
cd backend
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
```
Then open **`http://127.0.0.1:8000`** in your browser.

---

## 🔑 Login Credentials (Default)

| Role | Username | Password | Who is this for? |
| :--- | :--- | :--- | :--- |
| **Super Admin** | `nexus_admin` | `AdminPassword@2026` | **P. Vishruth (Nexus Solutions)** - Full technical, password & billing control |
| **Business Owner** | `balaji_owner` | `BalajiOwner@2026` | **Mukesh Kanodia (Balaji Traders)** - Executive receivables & campaign portal |

---

## 🛠️ How to Test All Main Workflows Step-by-Step

### 1. Test Workflow A: Tally File Import
1. Log in as **Super Admin** (`nexus_admin`).
2. Click **Tally Import** in the left sidebar.
3. Drag-and-drop or choose the sample file at:
   `uploads/sample_data/sample_tally_sales_outstanding.xlsx`
4. The system will auto-detect columns:
   - *Ledger ID* &rarr; Customer Code
   - *Party Name* &rarr; Customer Name
   - *Contact Mobile* &rarr; Mobile Number
   - *Voucher No* &rarr; Invoice Number
   - *Debit Amount* &rarr; Invoice Amount
   - *Credit Amount* &rarr; Received Amount
   - *Balance Due* &rarr; Outstanding Amount
5. Click **"Confirm & Import to Database"**.
6. All 5 sample parties and 6 vouchers are synchronized instantly into the SQLite/PostgreSQL database!

---

### 2. Test Workflow B: Outstanding Balances & Single Statement Dispatch
1. Go to **Outstanding Mgmt** (in Admin) or **Outstanding Payments** (in Owner).
2. You will see parties like:
   - *Sri Venkateshwara Steel Traders* &bull; Outstanding: ₹85,000.00
   - *Lakshmi Iron & Hardware Mart* &bull; Outstanding: ₹60,000.00
   - *Bhawani Commercial Agency* &bull; Outstanding: ₹73,000.00
3. Click the green **"Send Statement"** button next to any party.
4. The system instantly generates their itemized bill summary and dispatches via WhatsApp provider.
5. You will see a success message: *"Statement sent to Sri Venkateshwara Steel Traders!"*

---

### 3. Test Workflow C: Monday Weekly Automation & Dry-Run Simulator
1. Go to **Automation Scheduler** in the sidebar.
2. Click **"Dry-Run Simulation"**.
   - The engine checks customer balances, validates mobile numbers, formats the approved statement template, and simulates the entire batch without sending real messages.
3. Click **"Force Live Run Now"** to trigger the real dispatch engine immediately on-demand.
4. Check **WhatsApp Messages** tab to view the live delivery log with timestamps and Meta Message IDs (`wamid.HBgM...`).

---

### 4. Test Workflow D: Promotional Broadcast Campaigns
1. Go to **Promotional Campaigns**.
2. Notice the monthly counter: **0 / 2 Used** (2 campaigns included in the monthly ₹6,000 contract).
3. Click **"New Promotional Campaign"**:
   - Title: *Hyderabad Bulk Steel Festive Discount*
   - Template: *balaji_promotional_offer*
   - Audience: *All Eligible Active Parties*
4. Click **Save Campaign**, then click **Dispatch**.
5. Watch the delivered count update in real-time!

---

### 5. Test Workflow E: Commercial Billing & Support Tracking
1. Go to **Billing & Subscription** (Super Admin only).
2. View the commercial configuration:
   - **Setup Fee:** ₹30,000
   - **Monthly Subscription:** ₹6,000
   - **On-Site Visits:** ₹1,500/visit (2 included per month = ₹3,000)
   - **Total Monthly Contract Value:** ₹9,000 (plus setup fee in Month 1)
3. Click **Record Payment** to mark payments received from Mukesh Kanodia with cheque or bank reference.

---

## 📱 WhatsApp Provider: Simulation Mode vs Real Meta API

By default, the platform runs in **`MOCK_SIMULATION` mode**.
- ✅ Safe for testing on your laptop without needing Meta credit card or API keys.
- ✅ Generates real-looking Meta WhatsApp IDs (`wamid.HBgM...`).
- ✅ Records delivery timestamps, read receipts, and simulates all flows.

### When you are ready to send REAL WhatsApp messages to customers:
1. Go to **Settings** &rarr; **Official WhatsApp Business Cloud API Configuration**.
2. Change **Active Messaging Provider** to **`META CLOUD API`**.
3. Put your real credentials from `https://developers.facebook.com`:
   - `Phone Number ID`
   - `WhatsApp Business Account ID`
   - `Access Token`
4. Click **Save All Settings**. The system will now route messages directly through Meta's servers!

---

## 🧪 Running Automated Tests

To run the complete test suite (21 automated tests covering auth, RBAC, extra campaign grants, Sunday Tally replacement, 900-customer scale, WhatsApp sanitization, analytics, and backup/catch-up):
```powershell
cd backend
python -m pytest -v
```

---

## 📁 Project Architecture & Files

```text
balaji-traders/
├── backend/
│   ├── app/                    # FastAPI app, services, Meta API provider, APScheduler
│   ├── tests/                  # 21 Pytest integration & scale tests
│   └── requirements.txt        # Python dependencies
├── frontend/
│   ├── src/                    # React + TypeScript + Tailwind UI
│   ├── dist/                   # Prebuilt production static UI (served directly by FastAPI)
│   └── package.json
├── deploy/
│   ├── setup_vps.sh            # 1-command Ubuntu 24/7 cloud installer
│   └── backup_db.sh            # Daily SQLite backup script
├── docs/                       # Reference engineering guides
├── uploads/sample_data/        # Sample Tally Excel & CSV files
├── start_all.bat               # 1-Click Windows launcher (opens http://127.0.0.1:8000)
├── .env.example                # Environment & Meta WhatsApp config template
└── README.md                   # This documentation
```

---

## ☁️ Pre-Launch Checklist (For Partner Review & Tomorrow's Go-Live)

1. **Create `.env`** on the server by copying `.env.example` to `.env`:
   - Generate a random `SECRET_KEY`.
   - Set `ENVIRONMENT="production"`.
   - Switch `WHATSAPP_PROVIDER="meta"` and paste Meta `WHATSAPP_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCOUNT_ID`, and `WHATSAPP_APP_SECRET`.
2. **Change Default Passwords Immediately:**
   - Log in as `nexus_admin` -> go to **Settings** -> change Super Admin password and reset `balaji_owner` password before giving credentials to Mukesh Kanodia.
3. **24/7 Cloud Hosting (Ubuntu):**
   - Upload this folder to `/var/www/balaji-traders` on **Oracle Cloud Always Free (Ubuntu)** or **DigitalOcean `$4/mo` Bangalore (Ubuntu 24.04)** and run:
     `sudo bash /var/www/balaji-traders/deploy/setup_vps.sh YOUR_DOMAIN_OR_IP`

---

## 💬 Support & Inquiries
- **Technology Provider:** Nexus Solutions &bull; Technologies & Automations
- **Lead Developer:** P. Vishruth &bull; Hyderabad, Telangana, India
- **Client:** Balaji Traders (Mukesh Kanodia)
