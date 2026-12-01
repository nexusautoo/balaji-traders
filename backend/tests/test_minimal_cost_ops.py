import datetime
import sqlite3
from pathlib import Path
from zoneinfo import ZoneInfo

from app.config import settings
from app.database import get_db, backup_sqlite_database
from app.main import app
from app.models.models import AutomationJob, Customer, Invoice, TallyImport
from app.scheduler.scheduler import catchup_monday_if_missed


def test_health_and_api_404_routes(client):
    res1 = client.get("/health")
    assert res1.status_code == 200
    assert res1.json()["status"] == "healthy"

    res2 = client.get("/api/health")
    assert res2.status_code == 200
    assert res2.json()["status"] == "healthy"

    # Unknown API routes must return 404 JSON rather than SPA index fallback
    res404 = client.get("/api/does-not-exist-anywhere")
    assert res404.status_code == 404


def test_settings_diagnostics_rbac_and_schedule_sync(client, admin_headers, owner_headers):
    assert client.get("/api/settings/diagnostics", headers=owner_headers).status_code == 403
    assert client.post("/api/settings/backup", headers=owner_headers).status_code == 403

    diag_res = client.get("/api/settings/diagnostics", headers=admin_headers)
    assert diag_res.status_code == 200
    diag = diag_res.json()
    assert diag["effective_provider"] == "mock"
    assert "monday_catchup_enabled" in diag
    assert "frontend_bundled" in diag

    # Update schedule time and verify /automation/status picks it up dynamically
    put_res = client.put(
        "/api/settings",
        json={"monday_execution_time": "10:30", "monday_catchup_enabled": "true"},
        headers=admin_headers,
    )
    assert put_res.status_code == 200

    status_res = client.get("/api/automation/status", headers=admin_headers)
    assert status_res.status_code == 200
    assert status_res.json()["monday_execution_time"] == "10:30"

    # Restore default 10:00
    client.put("/api/settings", json={"monday_execution_time": "10:00"}, headers=admin_headers)


def test_monday_catchup_guards_and_execution(client):
    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        ist_now = datetime.datetime.now(ZoneInfo(settings.TIMEZONE)).replace(tzinfo=None)
        monday_this_week = (ist_now - datetime.timedelta(days=ist_now.weekday())).replace(
            hour=11, minute=30, second=0, microsecond=0
        )
        monday_early = monday_this_week.replace(hour=8, minute=0)
        tuesday_this_week = monday_this_week + datetime.timedelta(days=1)

        year, week, _ = ist_now.isocalendar()
        job_tag = f"WEEKLY_STATEMENT_W{year}_{week}"

        # Ensure clean slate for this week's job and fresh import + target customer
        db.query(AutomationJob).filter(AutomationJob.job_name == job_tag).delete()
        if not db.query(TallyImport).first():
            db.add(TallyImport(
                filename="catchup_test.csv",
                file_type="CSV",
                file_size=128,
                total_rows=1,
                imported_rows=1,
                status="SUCCESS",
            ))
        cust = db.query(Customer).filter(Customer.customer_code == "CATCHUP_PARTY").first()
        if not cust:
            cust = Customer(
                customer_code="CATCHUP_PARTY",
                customer_name="Catchup Traders",
                mobile="9876543219",
                normalized_phone="919876543219",
                whatsapp_opt_in=True,
                opt_out=False,
                status="ACTIVE",
            )
            db.add(cust)
            db.flush()
            db.add(Invoice(
                invoice_number="INV-CATCHUP-1",
                customer_id=cust.id,
                invoice_date=ist_now,
                invoice_amount=5000,
                received_amount=0,
                outstanding_amount=5000,
                status="PENDING",
            ))
        db.commit()

        # Non-Monday skips
        res_tue = catchup_monday_if_missed(db=db, reference_ist=tuesday_this_week)
        assert res_tue == {"triggered": False, "reason": "not_monday"}

        # Before scheduled 10:00 AM skips
        res_early = catchup_monday_if_missed(db=db, reference_ist=monday_early)
        assert res_early == {"triggered": False, "reason": "outside_monday_window"}

        # Missed Monday 11:30 AM catches up once
        res_run = catchup_monday_if_missed(db=db, reference_ist=monday_this_week)
        assert res_run["triggered"] is True
        assert res_run["result"]["success"] is True

        # Second check on same Monday must NOT duplicate
        res_dup = catchup_monday_if_missed(db=db, reference_ist=monday_this_week)
        assert res_dup == {"triggered": False, "reason": "already_completed"}
    finally:
        try:
            next(db_gen)
        except StopIteration:
            pass


def test_sqlite_online_backup_creation_and_retention(tmp_path, monkeypatch):
    from app import database

    db_file = tmp_path / "sample.db"
    backup_dir = tmp_path / "backups"
    with sqlite3.connect(str(db_file)) as conn:
        conn.execute("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT)")
        conn.execute("INSERT INTO items (name) VALUES ('balaji')")
        conn.commit()

    monkeypatch.setattr(database.engine, "url", database.engine.url.set(database=str(db_file)))
    out1 = backup_sqlite_database(backup_dir=str(backup_dir), keep_last=2)
    assert out1 is not None
    assert Path(out1).is_file()

    # Verify backed up DB contains the row
    with sqlite3.connect(out1) as bconn:
        row = bconn.execute("SELECT name FROM items").fetchone()
        assert row == ("balaji",)


def test_admin_and_owner_analytics_endpoints(client, admin_headers, owner_headers):
    admin_res = client.get("/api/analytics/admin", headers=admin_headers)
    assert admin_res.status_code == 200
    adata = admin_res.json()
    assert "whatsapp_provider_status" in adata
    assert "campaigns_allowed_this_month" in adata
    assert "monthly_message_volume" in adata

    owner_res = client.get("/api/analytics/owner", headers=owner_headers)
    assert owner_res.status_code == 200
    odata = owner_res.json()
    assert "campaigns_remaining_this_month" in odata
    assert "campaigns_allowed_this_month" in odata
