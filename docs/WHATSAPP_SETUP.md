# OFFICIAL META WHATSAPP CLOUD API SETUP
## BALAJI TRADERS – INTEGRATION GUIDE

### 1. Requirements for Production WhatsApp
1. A Meta Business Manager account for Balaji Traders.
2. A verified phone number that is **not** currently registered on personal WhatsApp.
3. A Meta Developer App with the **WhatsApp** product added.
4. Permanent System User Access Token with `whatsapp_business_messaging` permissions.

### 2. Required Credentials
Add these to your `.env` file or directly in the Super Admin **Settings** tab:
- `WHATSAPP_PROVIDER=meta`
- `WHATSAPP_API_TOKEN=<system_user_permanent_token>`
- `WHATSAPP_PHONE_NUMBER_ID=<15_digit_phone_id>`
- `WHATSAPP_ACCOUNT_ID=<15_digit_waba_id>`
- `WHATSAPP_WEBHOOK_VERIFY_TOKEN=nexus_balaji_verify_token_2026`

### 3. Configuring Webhooks in Meta App Dashboard
1. Go to **WhatsApp &gt; Configuration &gt; Webhooks**.
2. Callback URL: `https://your-domain.com/api/webhooks/whatsapp`
3. Verify Token: `nexus_balaji_verify_token_2026`
4. Click **Verify and Save**.
5. Under Webhook fields, click **Manage** and subscribe to:
   - `messages` (to receive delivery receipts: sent, delivered, read, failed).

### 4. Template Registration in Meta WhatsApp Manager
Register these 3 pre-configured templates under your WABA:
1. **`balaji_weekly_statement`** (Category: UTILITY)
2. **`balaji_promotional_offer`** (Category: MARKETING)
3. **`balaji_festival_greeting`** (Category: MARKETING)
