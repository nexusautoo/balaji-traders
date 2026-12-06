import pytest

def test_login_success_super_admin(client):
    response = client.post(
        "/api/auth/login",
        json={"username": "nexus_admin_test", "password": "TestAdminPass123"}
    )
    assert response.status_code == 200
    data = response.json()
    assert "access_token" in data
    assert data["user"]["role"] == "SUPER_ADMIN"
    assert data["user"]["username"] == "nexus_admin_test"

def test_login_success_business_owner(client):
    response = client.post(
        "/api/auth/login",
        json={"username": "balaji_owner_test", "password": "TestOwnerPass123"}
    )
    assert response.status_code == 200
    data = response.json()
    assert "access_token" in data
    assert data["user"]["role"] == "BUSINESS_OWNER"
    assert data["user"]["full_name"] == "Mukesh Kanodia (Test Owner)"

def test_login_invalid_password(client):
    response = client.post(
        "/api/auth/login",
        json={"username": "nexus_admin_test", "password": "WrongPassword"}
    )
    assert response.status_code == 401

def test_get_current_user_me(client, admin_headers):
    response = client.get("/api/auth/me", headers=admin_headers)
    assert response.status_code == 200
    assert response.json()["username"] == "nexus_admin_test"

def test_admin_can_reset_owner_password(client, admin_headers, owner_headers):
    # Owner must NOT be able to self-change or call admin reset
    self_change = client.post(
        "/api/auth/change-password",
        json={"current_password": "TestOwnerPass123", "new_password": "NewOwnerPass@99"},
        headers=owner_headers
    )
    assert self_change.status_code == 403

    forb = client.post(
        "/api/auth/admin/reset-owner-password",
        json={"new_password": "NewOwnerPass@99"},
        headers=owner_headers
    )
    assert forb.status_code == 403

    # Admin resets owner password, owner can log in with it, then reset back so other tests continue cleanly
    res = client.post(
        "/api/auth/admin/reset-owner-password",
        json={"new_password": "NewOwnerPass@99"},
        headers=admin_headers
    )
    assert res.status_code == 200

    login_new = client.post(
        "/api/auth/login",
        json={"username": "balaji_owner_test", "password": "NewOwnerPass@99"}
    )
    assert login_new.status_code == 200

    # Restore original test password
    restore = client.post(
        "/api/auth/admin/reset-owner-password",
        json={"new_password": "TestOwnerPass123"},
        headers=admin_headers
    )
    assert restore.status_code == 200


def test_unauthenticated_endpoints_return_401_and_logout_revokes_token(client):
    protected_gets = [
        "/api/auth/me",
        "/api/batches",
        "/api/batches/MONDAY/recipients",
        "/api/campaigns",
        "/api/campaigns/readiness",
        "/api/campaigns/media/1",
        "/api/campaigns/1/progress",
        "/api/templates",
        "/api/settings",
        "/api/settings/diagnostics",
        "/api/notifications",
    ]
    for path in protected_gets:
        assert client.get(path).status_code == 401, f"Expected 401 on GET {path}"

    assert client.post("/api/campaigns/send", json={"batch_day": "MONDAY", "message_text": "hi"}).status_code == 401
    assert client.post("/api/settings/test-send", json={"phone_number": "9876543210", "message_text": "hi"}).status_code == 401

    # Login, verify /me succeeds, then call /logout and verify old token is rejected with 401
    login_res = client.post(
        "/api/auth/login",
        json={"username": "balaji_owner_test", "password": "TestOwnerPass123"},
        headers={"X-Forwarded-For": "203.0.113.10"},
    )
    assert login_res.status_code == 200
    tok = login_res.json()["access_token"]
    hdr = {"Authorization": f"Bearer {tok}"}
    assert client.get("/api/auth/me", headers=hdr).status_code == 200
    assert client.post("/api/auth/logout", headers=hdr).status_code == 200
    assert client.get("/api/auth/me", headers=hdr).status_code == 401


def test_login_rate_limiting_returns_429(client):
    ip_hdr = {"X-Forwarded-For": "203.0.113.99"}
    for _ in range(10):
        res = client.post(
            "/api/auth/login",
            json={"username": "nexus_admin_test", "password": "WrongPassword"},
            headers=ip_hdr,
        )
        assert res.status_code == 401
    blocked = client.post(
        "/api/auth/login",
        json={"username": "nexus_admin_test", "password": "TestAdminPass123"},
        headers=ip_hdr,
    )
    assert blocked.status_code == 429


def test_username_rate_limit_cannot_be_bypassed_by_ip_spoofing_and_security_headers(client):
    # Even if X-Forwarded-For changes every attempt, failed attempts on same username trigger 429
    for idx in range(12):
        res = client.post(
            "/api/auth/login",
            json={"username": "brute_target_user", "password": "WrongPassword"},
            headers={"X-Forwarded-For": f"198.51.100.{idx + 1}"},
        )
        assert res.status_code == 401

    blocked = client.post(
        "/api/auth/login",
        json={"username": "brute_target_user", "password": "WrongPassword"},
        headers={"X-Forwarded-For": "198.51.100.250"},
    )
    assert blocked.status_code == 429

    # Verify security headers & strict CORS
    health = client.get("/api/health", headers={"Origin": "https://balaji-traders-one.vercel.app"})
    assert health.status_code == 200
    assert health.headers.get("x-content-type-options") == "nosniff"
    assert health.headers.get("x-frame-options") == "DENY"
    assert "default-src 'self'" in (health.headers.get("content-security-policy") or "")
    assert health.headers.get("access-control-allow-origin") == "https://balaji-traders-one.vercel.app"

    evil = client.get("/api/health", headers={"Origin": "https://evil.example.com"})
    assert evil.headers.get("access-control-allow-origin") is None


def test_owner_rbac_blocked_403_on_all_admin_send_customer_template_endpoints(client, owner_headers):
    for path in ["/api/templates", "/api/settings", "/api/settings/diagnostics"]:
        res = client.get(path, headers=owner_headers)
        assert res.status_code == 403, f"Expected 403 on GET {path}, got {res.status_code}"

    for method, path, kwargs in [
        ("post", "/api/campaigns/send", {"json": {"batch_day": "MONDAY", "message_text": "hi"}}),
        ("post", "/api/batches/swap-unassigned", {"json": {"target_customer_id": 1, "overflow_customer_id": 901}}),
        ("patch", "/api/batches/customers/1", {"json": {"mobile": "9876543210"}}),
        ("put", "/api/templates/1", {"json": {"language": "en"}}),
        ("put", "/api/settings", {"json": {"whatsapp_provider": "mock"}}),
        ("post", "/api/settings/sync-meta-templates", {}),
        ("post", "/api/settings/test-send", {"json": {"phone_number": "9876543210", "message_text": "hi"}}),
    ]:
        res = getattr(client, method)(path, headers=owner_headers, **kwargs)
        assert res.status_code == 403, f"Expected 403 on {method.upper()} {path}, got {res.status_code}"
