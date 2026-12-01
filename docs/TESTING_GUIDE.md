# TESTING & QUALITY ASSURANCE GUIDE
## BALAJI TRADERS AUTOMATION PLATFORM

### Test Execution Command
```powershell
cd "C:\Users\VISHRUTH\.gemini\antigravity\scratch\balaji-traders\backend"
python -m pytest -v
```

### Coverage Matrix
1. **Authentication Tests (`tests/test_auth.py`)**:
   - `test_login_success_super_admin`: Verifies JWT issuance, password hashing validation, and role tagging.
   - `test_login_success_business_owner`: Validates business owner login credentials and token claims.
   - `test_login_invalid_password`: Validates 401 Unauthorized on incorrect credentials.
   - `test_get_current_user_me`: Validates `/api/auth/me` profile decoding from Bearer token.
2. **Customer & Invoice Tests (`tests/test_customers_invoices.py`)**:
   - `test_create_and_get_customer`: Validates Indian phone normalization (+91 98765 43210 &rarr; 919876543210).
   - `test_create_invoice_and_balance_calculation`: Validates partial payment logic (₹50,000 billed - ₹20,000 received = ₹30,000 outstanding) and customer balance roll-up.
3. **Tally Synchronization & Statements Tests (`tests/test_tally_and_statements.py`)**:
   - `test_phone_normalization_and_validation`: Tests E.164 phone regex and 10/12-digit Indian number handling.
   - `test_tally_import_confirmation`: Tests preview, dynamic mapping, and database transaction commit with sample CSV.
   - `test_weekly_statement_dry_run`: Tests Monday automation engine simulation without live message dispatch.
4. **Campaigns & Security Tests (`tests/test_campaigns_security.py`)**:
   - `test_campaign_creation_and_allowance`: Tests 2-campaign monthly quota tracking.
   - `test_business_owner_forbidden_from_admin_apis`: Tests RBAC boundary (HTTP 403 Forbidden when business owner accesses audit logs or global settings).
   - `test_meta_webhook_verification`: Tests Meta webhook challenge handshake response.
