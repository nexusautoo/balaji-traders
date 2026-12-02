import pytest
from app.main import app
from app.database import get_db
from app.models.models import Customer, WhatsAppMessage, MessageTemplate


def test_no_automatic_scheduler_or_old_endpoints(client, admin_headers):
    # Ensure old automated endpoints are removed
    assert client.get("/api/automation/status", headers=admin_headers).status_code == 404
    assert client.get("/api/festivals", headers=admin_headers).status_code == 404
    assert client.get("/api/billing", headers=admin_headers).status_code == 404
    assert client.get("/api/invoices", headers=admin_headers).status_code == 404

    h = client.get("/api/health")
    assert h.status_code == 200
    assert h.json()["mode"] == "manual_batch_campaigns"


def test_image_upload_validation_and_serving(client, admin_headers, owner_headers):
    # Business Owner cannot upload campaign media (Super Admin only)
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01"
    owner_denied = client.post(
        "/api/campaigns/media",
        files={"file": ("promo.png", png_bytes, "image/png")},
        headers=owner_headers,
    )
    assert owner_denied.status_code == 403

    # Reject non-image files
    bad_res = client.post(
        "/api/campaigns/media",
        files={"file": ("script.txt", b"not an image", "text/plain")},
        headers=admin_headers,
    )
    assert bad_res.status_code == 400

    # Accept valid PNG signature
    ok_res = client.post(
        "/api/campaigns/media",
        files={"file": ("promo.png", png_bytes, "image/png")},
        headers=admin_headers,
    )
    assert ok_res.status_code == 200
    mdata = ok_res.json()
    assert mdata["filename"] == "promo.png"
    assert mdata["content_type"] == "image/png"

    # Preview URL serves exact image bytes
    img_res = client.get(mdata["preview_url"])
    assert img_res.status_code == 200
    assert img_res.content == png_bytes


def test_manual_send_isolation_progress_webhooks_and_retry(client, owner_headers, admin_headers):
    # Business Owner MUST NOT be able to send campaigns (403 Forbidden)
    owner_send_denied = client.post(
        "/api/campaigns/send",
        json={
            "batch_day": "MONDAY",
            "message_text": "Unauthorized owner blast",
        },
        headers=owner_headers,
    )
    assert owner_send_denied.status_code == 403

    # Upload an optional JPG image (Super Admin only)
    jpg_bytes = b"\xff\xd8\xff\xe0\x00\x10JFIF"
    media_res = client.post(
        "/api/campaigns/media",
        files={"file": ("diwali_offer.jpg", jpg_bytes, "image/jpeg")},
        headers=admin_headers,
    )
    assert media_res.status_code == 200
    media_id = media_res.json()["media_id"]

    # Super Admin sends manual campaign ONLY to MONDAY batch (150 customers, 1 invalid phone at Party 010)
    send_res = client.post(
        "/api/campaigns/send",
        json={
            "batch_day": "MONDAY",
            "campaign_name": "Monday Promo Blast #1",
            "message_text": "Flat 10% wholesale discount on photo frames this week!",
            "media_id": media_id,
            "confirm_duplicate_week": False,
        },
        headers=admin_headers,
    )
    assert send_res.status_code == 200
    camp = send_res.json()
    camp_id = camp["id"]
    assert camp["batch_day"] == "MONDAY"
    assert camp["target_count"] == 150

    # TestClient executes BackgroundTasks synchronously before returning, so dispatch already ran!
    prog_res = client.get(f"/api/campaigns/{camp_id}/progress", headers=owner_headers)
    assert prog_res.status_code == 200
    p_data = prog_res.json()
    c_summary = p_data["campaign"]
    recipients = p_data["recipients"]

    assert len(recipients) == 150
    # 149 valid phones submitted (status SUBMITTED, NOT prematurely marked DELIVERED!) + 1 invalid FAILED
    assert c_summary["submitted_count"] == 149
    assert c_summary["delivered_count"] == 0
    assert c_summary["failed_count"] == 1
    assert c_summary["pending_count"] == 0
    assert c_summary["progress_percent"] == 100.0
    assert c_summary["status"] == "PARTIAL"

    # Verify NO customer from TUESDAY..SATURDAY received a message in this campaign
    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        other_batch_msgs = (
            db.query(WhatsAppMessage)
            .join(Customer)
            .filter(
                WhatsAppMessage.campaign_id == camp_id,
                Customer.batch_day != "MONDAY",
            )
            .count()
        )
        assert other_batch_msgs == 0
    finally:
        try:
            next(db_gen)
        except StopIteration:
            pass

    # Verify WhatsApp webhook updates a SUBMITTED message to DELIVERED and READ
    first_wamid = next(r["whatsapp_message_id"] for r in recipients if r["whatsapp_message_id"])
    wh_res = client.post(
        "/api/webhooks/whatsapp",
        json={
            "entry": [
                {
                    "changes": [
                        {
                            "value": {
                                "statuses": [
                                    {"id": first_wamid, "status": "delivered"},
                                    {"id": first_wamid, "status": "read"},
                                ]
                            }
                        }
                    ]
                }
            ]
        },
    )
    assert wh_res.status_code == 200

    prog_after_wh = client.get(f"/api/campaigns/{camp_id}/progress", headers=owner_headers).json()
    assert prog_after_wh["campaign"]["delivered_count"] == 1
    assert prog_after_wh["campaign"]["read_count"] == 1

    # Simulate a temporary API failure on 1 valid recipient, then test Retry Eligible Failed ONLY retries that 1
    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        sample_valid_msg = (
            db.query(WhatsAppMessage)
            .filter(
                WhatsAppMessage.campaign_id == camp_id,
                WhatsAppMessage.status == "SUBMITTED",
            )
            .first()
        )
        sample_valid_msg.status = "FAILED"
        sample_valid_msg.failure_reason = "Temporary 429 rate limit"
        sample_valid_msg_id = sample_valid_msg.id
        db.commit()
    finally:
        try:
            next(db_gen)
        except StopIteration:
            pass

    # Business Owner cannot trigger retry or mock webhooks (403 Forbidden)
    assert client.post(f"/api/campaigns/{camp_id}/retry-failed", headers=owner_headers).status_code == 403
    assert client.post(f"/api/campaigns/{camp_id}/simulate-webhooks", headers=owner_headers).status_code == 403

    # Super Admin retries eligible failed recipient
    retry_res = client.post(f"/api/campaigns/{camp_id}/retry-failed", headers=admin_headers)
    assert retry_res.status_code == 200
    assert retry_res.json()["requeued_count"] == 1
    assert retry_res.json()["ineligible_skipped"] == 1  # the invalid 11-digit phone was NOT retried

    # Check the retried message is now SUBMITTED with retry_count == 1 and others were NOT resent
    prog_after_retry = client.get(f"/api/campaigns/{camp_id}/progress", headers=owner_headers).json()
    retried_item = next(r for r in prog_after_retry["recipients"] if r["id"] == sample_valid_msg_id)
    assert retried_item["status"] == "SUBMITTED"
    assert retried_item["retry_count"] == 1
    untouched_items = [r for r in prog_after_retry["recipients"] if r["id"] != sample_valid_msg_id and r["status"] == "SUBMITTED"]
    assert all(r["retry_count"] == 0 for r in untouched_items)

    # Verify weekly duplicate confirmation is required before sending another campaign to MONDAY this week
    dup_week_res = client.post(
        "/api/campaigns/send",
        json={
            "batch_day": "MONDAY",
            "message_text": "Second offer same week",
            "confirm_duplicate_week": False,
        },
        headers=admin_headers,
    )
    assert dup_week_res.status_code == 409
    assert dup_week_res.json()["detail"]["requires_confirmation"] is True

    # With confirm_duplicate_week=True, Super Admin proceeds cleanly
    confirmed_res = client.post(
        "/api/campaigns/send",
        json={
            "batch_day": "MONDAY",
            "message_text": "Second offer confirmed",
            "confirm_duplicate_week": True,
        },
        headers=admin_headers,
    )
    assert confirmed_res.status_code == 200

    # Campaign history & batch overview are visible read-only to Business Owner
    hist_res = client.get("/api/campaigns?batch_day=MONDAY", headers=owner_headers)
    assert hist_res.status_code == 200
    assert len(hist_res.json()) >= 2
    ov_res = client.get("/api/batches", headers=owner_headers)
    assert ov_res.status_code == 200
    assert ov_res.json()["batches"][0]["sent_this_week"] is True


def test_meta_readiness_requires_approved_template_in_live_mode(client, admin_headers, owner_headers):
    # Mark image template as PENDING
    tmpls = client.get("/api/templates", headers=admin_headers).json()
    img_tmpl = next(t for t in tmpls if t["header_type"] == "IMAGE")
    client.put(f"/api/templates/{img_tmpl['id']}", json={"approval_status": "PENDING"}, headers=admin_headers)

    # Switch requested provider to meta (even if token isn't live yet, check readiness blockers)
    client.put("/api/settings", json={"whatsapp_provider": "meta"}, headers=admin_headers)
    r_res = client.get("/api/campaigns/readiness?has_image=true", headers=owner_headers)
    assert r_res.status_code == 200
    rdata = r_res.json()
    assert rdata["requested_provider"] == "meta"
    assert len(rdata["blockers"]) >= 2  # Missing live token + unapproved image template

    # Restore mock mode & approved flag for clean test state
    client.put("/api/settings", json={"whatsapp_provider": "mock"}, headers=admin_headers)
    client.put(f"/api/templates/{img_tmpl['id']}", json={"approval_status": "APPROVED"}, headers=admin_headers)


def test_secret_token_redaction_and_single_test_send_rbac(client, admin_headers, owner_headers):
    # Write-only Meta token & app secret saved via Super Admin must NEVER come back in GET /api/settings
    put_res = client.put(
        "/api/settings",
        json={
            "whatsapp_api_token": "EAAG_TEST_SECRET_TOKEN_XYZ",
            "whatsapp_app_secret": "TEST_APP_SECRET_XYZ",
            "whatsapp_phone_number_id": "123456789012345",
        },
        headers=admin_headers,
    )
    assert put_res.status_code == 200

    get_res = client.get("/api/settings", headers=admin_headers)
    assert get_res.status_code == 200
    settings_json = get_res.json()
    assert "whatsapp_api_token" not in settings_json
    assert "whatsapp_app_secret" not in settings_json
    assert settings_json["whatsapp_phone_number_id"] == "123456789012345"

    diag = client.get("/api/settings/diagnostics", headers=admin_headers).json()
    assert diag["meta_token_configured"] is True
    assert diag["meta_app_secret_configured"] is True
    assert diag["phone_number_id_configured"] is True

    # Business Owner must get 403 on single test send
    owner_test = client.post(
        "/api/settings/test-send",
        json={"phone_number": "9876543210", "message_text": "Hello"},
        headers=owner_headers,
    )
    assert owner_test.status_code == 403

    # Super Admin can send 1 test message safely
    admin_test = client.post(
        "/api/settings/test-send",
        json={"phone_number": "9876543210", "message_text": "Single test promo"},
        headers=admin_headers,
    )
    assert admin_test.status_code == 200
    assert admin_test.json()["phone_number"] == "919876543210"

    # Clean up test token & phone id in test DB
    client.put(
        "/api/settings",
        json={
            "whatsapp_api_token": "mock_token",
            "whatsapp_app_secret": "mock_app_secret",
            "whatsapp_phone_number_id": "mock_phone_number_id",
        },
        headers=admin_headers,
    )
