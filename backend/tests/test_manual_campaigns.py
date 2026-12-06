import hmac
import hashlib
import json
import pytest
import httpx
from unittest.mock import patch, AsyncMock, MagicMock
from sqlalchemy.exc import IntegrityError
from app.main import app
from app.database import get_db
from app.models.models import Customer, WhatsAppMessage, MessageTemplate, SystemSetting
from app.integrations.whatsapp_provider import MetaWhatsAppCloudProvider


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

    # Unauthenticated access to media endpoint MUST be rejected with 401
    assert client.get(mdata["preview_url"]).status_code == 401

    # Authenticated preview URL serves exact image bytes
    img_res = client.get(mdata["preview_url"], headers=owner_headers)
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

    # Super Admin sends manual campaign ONLY to MONDAY batch with idempotency_key (202 Accepted)
    idem_key = "mon-idem-0001"
    send_res = client.post(
        "/api/campaigns/send",
        json={
            "batch_day": "MONDAY",
            "campaign_name": "Monday Promo Blast #1",
            "message_text": "Flat 10% wholesale discount on photo frames this week!",
            "media_id": media_id,
            "confirm_duplicate_week": False,
            "idempotency_key": idem_key,
        },
        headers=admin_headers,
    )
    assert send_res.status_code == 202
    camp = send_res.json()
    camp_id = camp["id"]
    assert camp["batch_day"] == "MONDAY"
    assert camp["target_count"] == 149  # 1 invalid excluded pre-send as SKIPPED

    # Submitting exact same idempotency_key again MUST return existing campaign without duplicating
    idem_repeat = client.post(
        "/api/campaigns/send",
        json={
            "batch_day": "MONDAY",
            "campaign_name": "Monday Promo Blast #1",
            "message_text": "Flat 10% wholesale discount on photo frames this week!",
            "media_id": media_id,
            "confirm_duplicate_week": False,
            "idempotency_key": idem_key,
        },
        headers=admin_headers,
    )
    assert idem_repeat.status_code == 200
    assert idem_repeat.json()["id"] == camp_id
    assert idem_repeat.json()["already_existed"] is True

    # TestClient executes BackgroundTasks synchronously before returning, so dispatch already ran!
    prog_res = client.get(f"/api/campaigns/{camp_id}/progress", headers=owner_headers)
    assert prog_res.status_code == 200
    p_data = prog_res.json()
    c_summary = p_data["campaign"]
    recipients = p_data["recipients"]

    assert len(recipients) == 150  # Includes 149 eligible + 1 SKIPPED audit entry
    # Invalid phone was excluded pre-send as SKIPPED; all 149 eligible valid phones submitted cleanly
    assert sum(1 for r in recipients if r["status"] == "SKIPPED") == 1
    assert c_summary["submitted_count"] == 149
    assert c_summary["delivered_count"] == 0
    assert c_summary["failed_count"] == 0
    assert c_summary["pending_count"] == 0
    assert c_summary["progress_percent"] == 100.0
    assert c_summary["status"] == "COMPLETED"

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

    # Verify WhatsApp webhook updates a SUBMITTED message to DELIVERED and READ, and out-of-order SENT never downgrades READ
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
                                    {"id": first_wamid, "status": "sent"},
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
    first_item = next(r for r in prog_after_wh["recipients"] if r["whatsapp_message_id"] == first_wamid)
    assert first_item["status"] == "READ"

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

    # Super Admin retries eligible failed recipient (202 Accepted)
    retry_res = client.post(f"/api/campaigns/{camp_id}/retry-failed", headers=admin_headers)
    assert retry_res.status_code == 202
    assert retry_res.json()["requeued_count"] == 1
    assert retry_res.json()["ineligible_skipped"] == 0  # invalid phone was already SKIPPED pre-send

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
    assert confirmed_res.status_code == 202

    # Verify Friday campaign excludes BOTH the invalid phone and the within-batch duplicate (148 queued, 2 SKIPPED)
    fri_send = client.post(
        "/api/campaigns/send",
        json={
            "batch_day": "FRIDAY",
            "message_text": "Friday offer excluding duplicate & invalid numbers",
            "confirm_duplicate_week": False,
        },
        headers=admin_headers,
    )
    assert fri_send.status_code == 202
    fri_prog = client.get(f"/api/campaigns/{fri_send.json()['id']}/progress", headers=owner_headers).json()
    assert fri_prog["campaign"]["target_count"] == 148
    assert fri_prog["campaign"]["submitted_count"] == 148
    assert sum(1 for r in fri_prog["recipients"] if r["status"] == "SKIPPED") == 2

    # Campaign history & batch overview are visible read-only to Business Owner
    hist_res = client.get("/api/campaigns?batch_day=MONDAY", headers=owner_headers)
    assert hist_res.status_code == 200
    assert len(hist_res.json()) >= 2
    ov_res = client.get("/api/batches", headers=owner_headers)
    assert ov_res.status_code == 200
    ov_json = ov_res.json()
    assert ov_json["batches"][0]["sent_this_week"] is True
    assert ov_json["monthly_quota_limit"] == 3900
    assert ov_json["monthly_sent_count"] >= 149
    assert "read_count" in ov_json["batches"][0]["latest_campaign"]


def test_meta_readiness_requires_approved_template_in_live_mode(client, admin_headers, owner_headers):
    # Mark image template as PENDING; manual override to APPROVED via PUT is strictly disallowed (400)
    tmpls = client.get("/api/templates", headers=admin_headers).json()
    img_tmpl = next(t for t in tmpls if t["header_type"] == "IMAGE")
    manual_approve_attempt = client.put(
        f"/api/templates/{img_tmpl['id']}",
        json={"approval_status": "APPROVED"},
        headers=admin_headers,
    )
    assert manual_approve_attempt.status_code == 400
    client.put(f"/api/templates/{img_tmpl['id']}", json={"approval_status": "PENDING"}, headers=admin_headers)

    # Switch requested provider to meta (check readiness blockers + can_send=False)
    client.put("/api/settings", json={"whatsapp_provider": "meta"}, headers=admin_headers)
    r_res = client.get("/api/campaigns/readiness?has_image=true", headers=owner_headers)
    assert r_res.status_code == 200
    rdata = r_res.json()
    assert rdata["requested_provider"] == "meta"
    assert rdata["can_send"] is False
    assert len(rdata["blockers"]) >= 2  # Missing live token + unapproved image template

    # Even if token & phone ID are configured, sending live MUST be blocked when template is PENDING
    client.put(
        "/api/settings",
        json={
            "whatsapp_api_token": "EAAG_VALID_TEST_TOKEN",
            "whatsapp_phone_number_id": "123456789012345",
            "whatsapp_business_account_id": "555666777888999",
        },
        headers=admin_headers,
    )
    img_id = client.post(
        "/api/campaigns/media",
        files={"file": ("check.png", b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01", "image/png")},
        headers=admin_headers,
    ).json()["media_id"]
    blocked_send = client.post(
        "/api/campaigns/send",
        json={"batch_day": "TUESDAY", "message_text": "Blocked live send", "media_id": img_id},
        headers=admin_headers,
    )
    assert blocked_send.status_code == 400
    assert blocked_send.json()["detail"]["readiness_error"] is True

    # Sync Templates from Meta pulls APPROVED status cleanly
    fake_resp = MagicMock()
    fake_resp.status_code = 200
    fake_resp.json.return_value = {
        "data": [
            {"id": "111", "name": "balaji_promo_text", "status": "APPROVED", "category": "MARKETING", "language": "en"},
            {"id": "222", "name": "balaji_promo_image", "status": "APPROVED", "category": "MARKETING", "language": "en"},
        ]
    }
    with patch("app.routers.settings.httpx.AsyncClient") as mock_http_cls:
        mock_http_cls.return_value.__aenter__.return_value.get = AsyncMock(return_value=fake_resp)
        sync_res = client.post("/api/settings/sync-meta-templates", headers=admin_headers)
    assert sync_res.status_code == 200
    assert sync_res.json()["success"] is True

    r_after_sync = client.get("/api/campaigns/readiness?has_image=true", headers=owner_headers).json()
    assert r_after_sync["image_template_approved"] is True
    assert r_after_sync["can_send"] is True

    # Ensure legacy mock templates (meta_tmpl_festival_v1, meta_tmpl_promo_v1) are deactivated & excluded from /api/templates
    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        db.add(MessageTemplate(template_name="meta_tmpl_festival_v1", category="MARKETING", body_text="mock", approval_status="APPROVED", is_active=True))
        db.add(MessageTemplate(template_name="meta_tmpl_promo_v1", category="MARKETING", body_text="mock", approval_status="APPROVED", is_active=True))
        db.commit()
    finally:
        try:
            next(db_gen)
        except StopIteration:
            pass

    with patch("app.routers.settings.httpx.AsyncClient") as mock_http_cls:
        mock_http_cls.return_value.__aenter__.return_value.get = AsyncMock(return_value=fake_resp)
        sync_res_2 = client.post("/api/settings/sync-meta-templates", headers=admin_headers)
    assert sync_res_2.status_code == 200
    tmpl_names = [t["template_name"] for t in client.get("/api/templates", headers=admin_headers).json()]
    assert "meta_tmpl_festival_v1" not in tmpl_names
    assert "meta_tmpl_promo_v1" not in tmpl_names

    # Restore mock mode & placeholders cleanly
    client.put(
        "/api/settings",
        json={
            "whatsapp_provider": "mock",
            "whatsapp_api_token": "mock_token",
            "whatsapp_phone_number_id": "mock_phone_number_id",
            "whatsapp_business_account_id": "mock_waba_id",
        },
        headers=admin_headers,
    )


def test_secret_token_redaction_encryption_and_single_test_send_rbac(client, admin_headers, owner_headers):
    # Write-only Meta token & app secret saved via Super Admin must be encrypted at rest AND NEVER returned by GET /api/settings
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

    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        tok_row = db.query(SystemSetting).filter(SystemSetting.key == "whatsapp_api_token").first()
        assert tok_row is not None
        assert tok_row.value.startswith("enc:v1:")
        assert "EAAG_TEST_SECRET_TOKEN_XYZ" not in tok_row.value
    finally:
        try:
            next(db_gen)
        except StopIteration:
            pass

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

    # Test fail-closed HMAC webhook verification when in meta mode
    client.put("/api/settings", json={"whatsapp_provider": "meta"}, headers=admin_headers)
    payload_bytes = json.dumps({"entry": []}).encode("utf-8")
    assert client.post("/api/webhooks/whatsapp", content=payload_bytes).status_code == 403
    bad_sig = client.post("/api/webhooks/whatsapp", content=payload_bytes, headers={"X-Hub-Signature-256": "sha256=deadbeef"})
    assert bad_sig.status_code == 403
    valid_sig = "sha256=" + hmac.new(b"TEST_APP_SECRET_XYZ", payload_bytes, hashlib.sha256).hexdigest()
    ok_wh = client.post("/api/webhooks/whatsapp", content=payload_bytes, headers={"X-Hub-Signature-256": valid_sig})
    assert ok_wh.status_code == 200
    client.put("/api/settings", json={"whatsapp_provider": "mock"}, headers=admin_headers)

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


@pytest.mark.asyncio
async def test_meta_provider_does_not_auto_retry_on_timeout():
    provider = MetaWhatsAppCloudProvider(api_token="tok", phone_number_id="123", app_secret="sec")
    mock_client = AsyncMock()
    mock_client.post.side_effect = httpx.ReadTimeout("timed out after request sent")
    res = await provider.send_template_message(
        recipient_phone="9876543210",
        template_name="balaji_promo_text",
        language_code="en",
        components=[],
        client=mock_client,
    )
    assert res["success"] is False
    assert res["status"] == "FAILED"
    assert res["error_code"] == "TIMEOUT_UNCONFIRMED"
    assert mock_client.post.call_count == 1  # Strictly NO duplicate send retry on timeout!


def test_timeout_unconfirmed_not_retried_and_reconciled_by_webhook_and_unique_constraint(client, admin_headers, owner_headers):
    # Launch a Wednesday campaign in mock mode
    send_res = client.post(
        "/api/campaigns/send",
        json={"batch_day": "WEDNESDAY", "message_text": "Wednesday timeout safety test"},
        headers=admin_headers,
    )
    assert send_res.status_code == 202
    camp_id = send_res.json()["id"]

    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        msg = (
            db.query(WhatsAppMessage)
            .filter(
                WhatsAppMessage.campaign_id == camp_id,
                WhatsAppMessage.status == "SUBMITTED",
            )
            .first()
        )
        assert msg is not None
        target_phone = msg.phone_number
        target_msg_id = msg.id
        # Simulate that this message timed out after request transmission (no wamid received)
        msg.status = "FAILED"
        msg.error_code = "TIMEOUT_UNCONFIRMED"
        msg.whatsapp_message_id = None
        msg.failure_reason = "Request timed out before Meta confirmation"
        db.commit()

        # Verify DB partial unique constraint prevents inserting duplicate active phone in same campaign
        dup_row = WhatsAppMessage(
            customer_id=msg.customer_id + 9000,
            phone_number=target_phone,
            campaign_id=camp_id,
            content_preview="dup",
            status="QUEUED",
        )
        db.add(dup_row)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
    finally:
        try:
            next(db_gen)
        except StopIteration:
            pass

    # Retry Eligible Failed MUST NOT re-send TIMEOUT_UNCONFIRMED rows (returns 400 when none eligible)
    retry_res = client.post(f"/api/campaigns/{camp_id}/retry-failed", headers=admin_headers)
    assert retry_res.status_code == 400
    assert "unconfirmed timeout" in retry_res.json()["detail"].lower()

    # Later Meta webhook arrives with recipient_id + wamid -> reconciles TIMEOUT_UNCONFIRMED safely!
    reconciled_wamid = "wamid.HBgM_RECONCILED_TIMEOUT_123"
    wh_res = client.post(
        "/api/webhooks/whatsapp",
        json={
            "entry": [
                {
                    "changes": [
                        {
                            "value": {
                                "statuses": [
                                    {
                                        "id": reconciled_wamid,
                                        "recipient_id": target_phone,
                                        "status": "delivered",
                                    }
                                ]
                            }
                        }
                    ]
                }
            ]
        },
    )
    assert wh_res.status_code == 200

    prog = client.get(f"/api/campaigns/{camp_id}/progress", headers=owner_headers).json()
    reconciled_item = next(r for r in prog["recipients"] if r["id"] == target_msg_id)
    assert reconciled_item["status"] == "DELIVERED"
    assert reconciled_item["whatsapp_message_id"] == reconciled_wamid
    assert prog["campaign"]["failed_count"] == 0


@pytest.mark.asyncio
async def test_meta_provider_retries_max_2_on_429_and_not_on_400():
    provider = MetaWhatsAppCloudProvider(api_token="tok", phone_number_id="123", app_secret="sec")

    resp_429 = MagicMock()
    resp_429.status_code = 429
    resp_429.headers = {}
    resp_429.json.return_value = {"error": {"message": "Rate limit hit", "code": 80007}}

    resp_ok = MagicMock()
    resp_ok.status_code = 200
    resp_ok.headers = {}
    resp_ok.json.return_value = {"messages": [{"id": "wamid.RETRY_OK"}]}

    mock_client = AsyncMock()
    mock_client.post.side_effect = [resp_429, resp_429, resp_ok]

    with patch("app.integrations.whatsapp_provider.asyncio.sleep", new=AsyncMock()) as sleep_mock:
        res = await provider.send_template_message(
            recipient_phone="9876543210",
            template_name="balaji_promo_text",
            language_code="en",
            components=[],
            client=mock_client,
        )
    assert res["success"] is True
    assert res["message_id"] == "wamid.RETRY_OK"
    assert mock_client.post.call_count == 3  # 1 initial + 2 retries
    assert sleep_mock.call_count == 2

    # HTTP 400 must fail immediately without retries
    resp_400 = MagicMock()
    resp_400.status_code = 400
    resp_400.headers = {}
    resp_400.json.return_value = {"error": {"message": "Invalid parameter", "code": 100}}
    mock_client.post.reset_mock()
    mock_client.post.side_effect = [resp_400]

    res_400 = await provider.send_template_message(
        recipient_phone="9876543210",
        template_name="balaji_promo_text",
        language_code="en",
        components=[],
        client=mock_client,
    )
    assert res_400["success"] is False
    assert res_400["status"] == "FAILED"
    assert mock_client.post.call_count == 1
