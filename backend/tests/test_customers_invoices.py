import pytest

def test_create_and_get_customer(client, admin_headers):
    # Create customer
    payload = {
        "customer_code": "TEST_CUST_1",
        "customer_name": "Balaji Hyderabad Mart",
        "mobile": "+91 98765 43210",
        "address": "Ranigunj, Hyderabad",
        "whatsapp_opt_in": True,
        "opt_out": False,
        "status": "ACTIVE"
    }
    create_res = client.post("/api/customers", json=payload, headers=admin_headers)
    assert create_res.status_code == 200
    created = create_res.json()
    assert created["customer_code"] == "TEST_CUST_1"
    assert created["normalized_phone"] == "919876543210"

    # Get customer details
    get_res = client.get(f"/api/customers/{created['id']}", headers=admin_headers)
    assert get_res.status_code == 200
    assert get_res.json()["customer_name"] == "Balaji Hyderabad Mart"

def test_create_invoice_and_balance_calculation(client, admin_headers):
    # Get existing customer
    cust = client.get("/api/customers?search=TEST_CUST_1", headers=admin_headers).json()[0]
    
    # Create invoice with partial payment
    inv_payload = {
        "invoice_number": "INV-TEST-001",
        "customer_id": cust["id"],
        "invoice_date": "2026-11-20T10:00:00",
        "invoice_amount": 50000.00,
        "received_amount": 20000.00,
        "outstanding_amount": 30000.00,
        "status": "PARTIALLY_PAID"
    }
    inv_res = client.post("/api/invoices", json=inv_payload, headers=admin_headers)
    assert inv_res.status_code == 200
    data = inv_res.json()
    assert data["invoice_number"] == "INV-TEST-001"
    assert float(data["outstanding_amount"]) == 30000.00
    assert data["status"] == "PARTIALLY_PAID"

    # Verify customer outstanding recalculated
    cust_res = client.get(f"/api/customers/{cust['id']}", headers=admin_headers)
    assert float(cust_res.json()["total_outstanding"]) == 30000.00
