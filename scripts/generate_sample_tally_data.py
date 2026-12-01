import os
import pandas as pd
from datetime import datetime, timedelta

def create_sample_files():
    out_dir = r"C:\Users\VISHRUTH\.gemini\antigravity\scratch\balaji-traders\uploads\sample_data"
    os.makedirs(out_dir, exist_ok=True)

    today = datetime.now()

    sample_rows = [
        {
            "Ledger ID": "CUST_1001",
            "Party Name": "Sri Venkateshwara Steel Traders",
            "Contact Mobile": "9876543210",
            "Voucher No": "INV-2026-001",
            "Voucher Date": (today - timedelta(days=20)).strftime("%d-%m-%Y"),
            "Due Date": (today + timedelta(days=10)).strftime("%d-%m-%Y"),
            "Debit Amount": 75000.00,
            "Credit Amount": 25000.00,
            "Balance Due": 50000.00,
            "City": "Ranigunj, Hyderabad",
            "Email": "venkateshwara.steel@gmail.com"
        },
        {
            "Ledger ID": "CUST_1001",
            "Party Name": "Sri Venkateshwara Steel Traders",
            "Contact Mobile": "9876543210",
            "Voucher No": "INV-2026-002",
            "Voucher Date": (today - timedelta(days=10)).strftime("%d-%m-%Y"),
            "Due Date": (today + timedelta(days=20)).strftime("%d-%m-%Y"),
            "Debit Amount": 35000.00,
            "Credit Amount": 0.00,
            "Balance Due": 35000.00,
            "City": "Ranigunj, Hyderabad",
            "Email": "venkateshwara.steel@gmail.com"
        },
        {
            "Ledger ID": "CUST_1002",
            "Party Name": "Lakshmi Iron & Hardware Mart",
            "Contact Mobile": "9123456780",
            "Voucher No": "INV-2026-003",
            "Voucher Date": (today - timedelta(days=25)).strftime("%d-%m-%Y"),
            "Due Date": (today - timedelta(days=5)).strftime("%d-%m-%Y"),
            "Debit Amount": 120000.00,
            "Credit Amount": 60000.00,
            "Balance Due": 60000.00,
            "City": "Begum Bazar, Hyderabad",
            "Email": "lakshmi.iron@rediffmail.com"
        },
        {
            "Ledger ID": "CUST_1003",
            "Party Name": "Kothari Building Supplies",
            "Contact Mobile": "9848012345",
            "Voucher No": "INV-2026-004",
            "Voucher Date": (today - timedelta(days=15)).strftime("%d-%m-%Y"),
            "Due Date": (today + timedelta(days=15)).strftime("%d-%m-%Y"),
            "Debit Amount": 45000.00,
            "Credit Amount": 45000.00,
            "Balance Due": 0.00,
            "City": "Secunderabad",
            "Email": "kothari.supplies@yahoo.com"
        },
        {
            "Ledger ID": "CUST_1004",
            "Party Name": "Bhawani Commercial Agency",
            "Contact Mobile": "9988776655",
            "Voucher No": "INV-2026-005",
            "Voucher Date": (today - timedelta(days=5)).strftime("%d-%m-%Y"),
            "Due Date": (today + timedelta(days=25)).strftime("%d-%m-%Y"),
            "Debit Amount": 88000.00,
            "Credit Amount": 15000.00,
            "Balance Due": 73000.00,
            "City": "Kukatpally, Hyderabad",
            "Email": "bhawani.commercial@gmail.com"
        },
        {
            "Ledger ID": "CUST_1005",
            "Party Name": "Royal Pipes & Fittings Co",
            "Contact Mobile": "9700112233",
            "Voucher No": "INV-2026-006",
            "Voucher Date": (today - timedelta(days=3)).strftime("%d-%m-%Y"),
            "Due Date": (today + timedelta(days=27)).strftime("%d-%m-%Y"),
            "Debit Amount": 19500.00,
            "Credit Amount": 0.00,
            "Balance Due": 19500.00,
            "City": "Sanath Nagar, Hyderabad",
            "Email": "royalpipes.hyd@outlook.com"
        }
    ]

    df = pd.DataFrame(sample_rows)
    
    # Save CSV
    csv_path = os.path.join(out_dir, "sample_tally_sales_outstanding.csv")
    df.to_csv(csv_path, index=False)
    print(f"Generated sample CSV at: {csv_path}")

    # Save Excel
    xlsx_path = os.path.join(out_dir, "sample_tally_sales_outstanding.xlsx")
    with pd.ExcelWriter(xlsx_path, engine="openpyxl") as writer:
        df.to_excel(writer, sheet_name="Sales & Outstanding", index=False)
    print(f"Generated sample Excel at: {xlsx_path}")

if __name__ == "__main__":
    create_sample_files()
