# TALLY EXCEL & CSV SYNCHRONIZATION GUIDE
## BALAJI TRADERS ACCOUNTING EXPORT PROCEDURE

### 1. Exporting from Tally ERP 9 / TallyPrime
1. Open Tally and load **Balaji Traders** company ledger.
2. Press `Alt + G` &rarr; Type **Bills Outstanding** (or go to *Gateway of Tally &gt; Display More Reports &gt; Statements of Accounts &gt; Outstandings &gt; Ledgers*).
3. Press `Alt + E` (Export).
4. Select Format: **Excel (Spreadsheet)** or **CSV (Comma Delimited)**.
5. Save the file to your computer.

### 2. Uploading into Balaji Traders Automation Platform
1. Log into the portal as **Super Admin** (`nexus_admin`).
2. Navigate to **Tally Import** in the sidebar.
3. Select your exported file (`.xlsx` or `.csv`).
4. The system analyzes headers and automatically matches:
   - `Party Name` &rarr; Customer Name
   - `Contact / Phone` &rarr; Mobile Number
   - `Bill No / Ref No` &rarr; Invoice Number
   - `Debit` &rarr; Invoice Amount
   - `Credit` &rarr; Received Amount
   - `Balance` &rarr; Outstanding Amount
5. Review the preview data in the table.
6. Click **Confirm & Import to Database**.
7. The system updates existing customer balances, creates new accounts, and calculates net receivables.
