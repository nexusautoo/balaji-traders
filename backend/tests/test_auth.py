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
