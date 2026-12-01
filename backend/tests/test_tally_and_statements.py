import os
import pytest
from app.integrations.whatsapp_provider import normalize_phone_number, is_valid_phone

def test_phone_normalization_and_validation():
    assert normalize_phone_number("+91 98765-43210") == "919876543210"
    assert normalize_phone_number("09876543210") == "919876543210"
    assert normalize_phone_number("9876543210") == "919876543210"
    assert is_valid_phone("9876543210") is True
    assert is_valid_phone("12345") is False

def test_tally_import_confirmation(client, admin_headers):
    # Locate sample CSV relative to workspace root
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    csv_sample_path = os.path.join(repo_root, "uploads", "sample_data", "sample_tally_sales_outstanding.csv")
    assert os.path.exists(csv_sample_path)

    # Preview file
    with open(csv_sample_path, "rb") as f:
        preview_res = client.post(
            "/api/tally/preview",
            files={"file": ("sample_tally_sales_outstanding.csv", f, "text/csv")},
            headers=admin_headers
        )
    assert preview_res.status_code == 200
    pdata = preview_res.json()
    assert len(pdata["columns"]) > 0

    # Confirm import
    confirm_res = client.post(
        "/api/tally/confirm",
        json={
            "filename": "sample_tally_sales_outstanding.csv",
            "column_mapping": pdata["suggested_mapping"],
            "is_full_snapshot": True
        },
        headers=admin_headers
    )
    assert confirm_res.status_code == 200
    res_data = confirm_res.json()
    assert res_data["imported_rows"] > 0
    assert res_data["status"] in ["SUCCESS", "PARTIAL"]

    # Confirm old Excel/CSV files are deleted from uploads/tally after import
    from app.config import settings
    leftover = [f for f in os.listdir(settings.UPLOAD_DIR) if os.path.isfile(os.path.join(settings.UPLOAD_DIR, f))]
    assert leftover == []

def test_new_sunday_excel_replaces_old_pending_balances(client, admin_headers):
    # Upload a smaller Monday/Sunday sheet containing only 1 pending party;
    # previously pending invoices absent from this sheet must be cleared so Monday only runs on the new sheet.
    new_csv = (
        "Ledger ID,Party Name,Contact Mobile,Voucher No,Voucher Date,Due Date,Debit Amount,Credit Amount,Balance Due\n"
        "CUST_NEW_ONLY,New Sunday Party,9876543211,INV-SUNDAY-NEW,29-11-2026,29-12-2026,10000,0,10000\n"
    ).encode("utf-8")

    preview_res = client.post(
        "/api/tally/preview",
        files={"file": ("sunday_fresh.csv", new_csv, "text/csv")},
        headers=admin_headers
    )
    assert preview_res.status_code == 200
    pdata = preview_res.json()

    confirm_res = client.post(
        "/api/tally/confirm",
        json={
            "filename": "sunday_fresh.csv",
            "column_mapping": pdata["suggested_mapping"],
            "is_full_snapshot": True
        },
        headers=admin_headers
    )
    assert confirm_res.status_code == 200

    # Dry-run should now ONLY target the single party from the newly uploaded Excel
    dry_res = client.post("/api/automation/trigger-monday?dry_run=true&force=true", headers=admin_headers)
    assert dry_res.status_code == 200
    d = dry_res.json()
    assert d["total_targets"] == 1
    assert d["preview_items"][0]["customer_name"] == "New Sunday Party"

def test_weekly_statement_dry_run(client, admin_headers):
    res = client.post("/api/automation/trigger-monday?dry_run=true&force=true", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["success"] is True
    assert data["dry_run"] is True
    assert data["total_targets"] > 0

def test_900_customers_scale_and_meta_param_sanitization(client, admin_headers):
    import datetime
    from decimal import Decimal
    from app.database import get_db
    from app.main import app
    from app.models.models import Customer, Invoice
    from app.services.statement_service import StatementService

    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        base_idx = 1000
        customers = []
        for i in range(900):
            customers.append(Customer(
                customer_code=f"SCALE_{base_idx + i}",
                customer_name=f"Hyderabad Steel Party {i}",
                mobile=f"98765{i:05d}"[:10],
                normalized_phone=f"9198765{i:05d}"[:12],
                whatsapp_opt_in=True,
                opt_out=False,
                status="ACTIVE"
            ))
        db.add_all(customers)
        db.flush()

        invoices = []
        now = datetime.datetime.utcnow()
        for idx, c in enumerate(customers):
            invoices.append(Invoice(
                invoice_number=f"SCALE-INV-{idx}",
                customer_id=c.id,
                invoice_date=now,
                invoice_amount=Decimal("15000.00"),
                received_amount=Decimal("5000.00"),
                outstanding_amount=Decimal("10000.00"),
                status="PARTIALLY_PAID"
            ))
        db.add_all(invoices)
        db.commit()

        # Verify Meta API param has zero newlines/tabs
        calc = StatementService.calculate_customer_outstanding(customers[0])
        assert "\n" not in calc["invoice_details_api"]
        assert "\t" not in calc["invoice_details_api"]
    finally:
        try:
            next(db_gen)
        except StopIteration:
            pass

    # Verify /api/customers returns all 900+ customers in one call (not capped at 100)
    list_res = client.get("/api/customers", headers=admin_headers)
    assert list_res.status_code == 200
    assert len(list_res.json()) >= 900

    # Verify weekly statement dispatch across 900+ customers succeeds rapidly
    blast_res = client.post("/api/automation/trigger-monday?dry_run=false&force=true", headers=admin_headers)
    assert blast_res.status_code == 200
    b_data = blast_res.json()
    assert b_data["success"] is True
    assert b_data["total_targets"] >= 900
    assert b_data["success_count"] >= 900
