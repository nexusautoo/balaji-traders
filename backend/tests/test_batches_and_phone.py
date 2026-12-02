import io
import pandas as pd
from app.integrations.whatsapp_provider import extract_first_phone, normalize_phone_number, is_valid_phone
from app.models.models import Customer, BATCH_DAYS


def test_first_phone_extraction_and_normalization():
    # Two numbers separated by comma, slash, or space -> takes ONLY the first
    assert extract_first_phone("9848071959, 9347883255") == "9848071959"
    assert extract_first_phone("7036383434,/7093143034") == "7036383434"
    assert extract_first_phone("9876543210 9123456789") == "9876543210"
    # Excel float artifacts
    assert extract_first_phone(9100527801.0) == "9100527801"
    assert normalize_phone_number("9100527801.0") == "919100527801"
    assert normalize_phone_number("+91 98765-43210 / 9123456789") == "919876543210"
    assert normalize_phone_number("09876543210") == "919876543210"
    assert is_valid_phone("9876543210") is True
    assert is_valid_phone("99510221531") is False  # 11-digit typo


def test_900_customers_six_batches_of_150(client, admin_headers, owner_headers):
    # Generate a 900-customer CSV including multi-number strings and 2 invalid numbers
    lines = ["Customer Name,Phone Number"]
    for i in range(1, 901):
        if i == 5:
            phone = "9848071959, 9347883255"  # 2 numbers -> takes first
        elif i == 10:
            phone = "99510221531"  # invalid 11-digit in Monday batch
        elif i == 610:
            phone = "12345"  # invalid short in Friday batch
        else:
            # Valid 10-digit Indian mobile numbers starting with 9
            phone = f"9{800000000 + i:09d}"
        lines.append(f"Party {i:03d},{phone}")

    csv_bytes = "\n".join(lines).encode("utf-8")

    # Owner cannot import customers (RBAC)
    owner_up = client.post(
        "/api/batches/import",
        files={"file": ("customers_900.csv", csv_bytes, "text/csv")},
        headers=owner_headers,
    )
    assert owner_up.status_code == 403

    # Admin imports 900 customers
    res = client.post(
        "/api/batches/import",
        files={"file": ("customers_900.csv", csv_bytes, "text/csv")},
        headers=admin_headers,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["imported_count"] == 900
    assert data["total_customers_in_db"] == 900

    # Re-importing same file must NOT create duplicates
    res_dup = client.post(
        "/api/batches/import",
        files={"file": ("customers_900.csv", csv_bytes, "text/csv")},
        headers=admin_headers,
    )
    assert res_dup.status_code == 200
    assert res_dup.json()["imported_count"] == 0
    assert res_dup.json()["skipped_duplicates"] == 900
    assert res_dup.json()["total_customers_in_db"] == 900

    # Verify all 6 weekday batches have EXACTLY 150 customers
    overview_res = client.get("/api/batches", headers=owner_headers)
    assert overview_res.status_code == 200
    ov = overview_res.json()
    assert ov["total_customers_in_db"] == 900
    assert len(ov["batches"]) == 6

    for idx, day in enumerate(BATCH_DAYS):
        card = ov["batches"][idx]
        assert card["batch_day"] == day
        assert card["total_customers"] == 150
        assert card["first_customer_name"] == f"Party {idx * 150 + 1:03d}"
        assert card["last_customer_name"] == f"Party {(idx + 1) * 150:03d}"
        assert len(card["sample_recipients"]) == 3

    # Verify batch 1 (Monday) contains Customers 1..150 and batch 2 (Tuesday) contains 151..300
    mon_res = client.get("/api/batches/MONDAY/recipients", headers=owner_headers).json()
    assert mon_res["total_customers"] == 150
    assert mon_res["recipients"][0]["customer_name"] == "Party 001"
    assert mon_res["recipients"][4]["original_mobile"] == "9848071959"  # First number only!
    assert mon_res["recipients"][9]["validation_status"] == "INVALID_PHONE"
    assert mon_res["recipients"][149]["customer_name"] == "Party 150"

    tue_res = client.get("/api/batches/TUESDAY/recipients", headers=owner_headers).json()
    assert tue_res["total_customers"] == 150
    assert tue_res["recipients"][0]["customer_name"] == "Party 151"
    assert tue_res["recipients"][149]["customer_name"] == "Party 300"

    sat_res = client.get("/api/batches/SATURDAY/recipients", headers=owner_headers).json()
    assert sat_res["total_customers"] == 150
    assert sat_res["recipients"][0]["customer_name"] == "Party 751"
    assert sat_res["recipients"][149]["customer_name"] == "Party 900"
