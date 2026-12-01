import pytest

def test_campaign_creation_and_allowance(client, owner_headers):
    # Business owner creates campaign
    res = client.post(
        "/api/campaigns",
        json={
            "name": "Special Diwali Steel Booking",
            "description": "5% discount on bulk rods",
            "template_id": 2,  # promo template
            "audience_type": "ALL"
        },
        headers=owner_headers
    )
    assert res.status_code == 200
    data = res.json()
    assert data["name"] == "Special Diwali Steel Booking"

    # Check monthly usage
    usage_res = client.get("/api/campaigns/usage", headers=owner_headers)
    assert usage_res.status_code == 200
    u_data = usage_res.json()
    assert u_data["allowed"] == 2
    assert u_data["used"] >= 1

def test_business_owner_forbidden_from_admin_apis(client, owner_headers):
    # Business owner must NOT access admin analytics, audit, billing, settings, automation, tally, festivals, or grant
    assert client.get("/api/audit", headers=owner_headers).status_code == 403
    assert client.get("/api/analytics/admin", headers=owner_headers).status_code == 403
    assert client.get("/api/billing", headers=owner_headers).status_code == 403
    assert client.get("/api/billing/config", headers=owner_headers).status_code == 403
    assert client.get("/api/settings", headers=owner_headers).status_code == 403
    assert client.put("/api/settings", json={"whatsapp_provider": "meta"}, headers=owner_headers).status_code == 403
    assert client.get("/api/automation/status", headers=owner_headers).status_code == 403
    assert client.post("/api/automation/trigger-monday?dry_run=true", headers=owner_headers).status_code == 403
    assert client.get("/api/tally/history", headers=owner_headers).status_code == 403
    assert client.get("/api/festivals", headers=owner_headers).status_code == 403
    assert client.post(
        "/api/campaigns/grant",
        json={"extra_campaigns": 1, "amount_charged": 2000, "notes": "Unauthorized attempt"},
        headers=owner_headers
    ).status_code == 403

def test_campaign_limit_and_super_admin_grant_flow(client, owner_headers, admin_headers):
    # Ensure owner exhausts remaining included slot (test 1 already used 1 of 2)
    usage = client.get("/api/campaigns/usage", headers=owner_headers).json()
    while usage["remaining"] > 0:
        res = client.post(
            "/api/campaigns",
            json={
                "name": "Quota Fill Offer",
                "description": "Exhaust included quota",
                "template_id": 2,
                "audience_type": "ALL"
            },
            headers=owner_headers
        )
        assert res.status_code == 200
        usage = client.get("/api/campaigns/usage", headers=owner_headers).json()

    assert usage["remaining"] == 0

    # Owner must be blocked once monthly quota is exhausted
    blocked_res = client.post(
        "/api/campaigns",
        json={
            "name": "Extra Paid Promo Blocked",
            "description": "Should fail before grant",
            "template_id": 2,
            "audience_type": "ALL"
        },
        headers=owner_headers
    )
    assert blocked_res.status_code == 403

    # Super Admin grants 1 extra slot after confirming payment
    grant_res = client.post(
        "/api/campaigns/grant",
        json={"extra_campaigns": 1, "amount_charged": 2000, "notes": "Paid via UPI Ref 9988"},
        headers=admin_headers
    )
    assert grant_res.status_code == 200
    g_data = grant_res.json()
    assert g_data["usage"]["allowed"] == 3
    assert g_data["usage"]["extra_granted"] == 1
    assert g_data["usage"]["remaining"] == 1

    # Owner can now create the unlocked campaign
    unlocked_res = client.post(
        "/api/campaigns",
        json={
            "name": "Unlocked Extra Campaign",
            "description": "After payment",
            "template_id": 2,
            "audience_type": "ALL"
        },
        headers=owner_headers
    )
    assert unlocked_res.status_code == 200
    assert unlocked_res.json()["status"] == "APPROVED"

    # Billing record tracks the extra campaign charge
    billing = client.get("/api/billing", headers=admin_headers).json()
    assert len(billing) >= 1
    assert float(billing[0]["additional_campaign_charges"]) >= 2000.0

def test_meta_webhook_verification(client):
    res = client.get(
        "/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=nexus_balaji_verify_token_2026&hub.challenge=11223344"
    )
    assert res.status_code == 200
    assert res.text == "11223344"
