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
    assert normalize_phone_number("0091 98765-43210") == "919876543210"
    assert normalize_phone_number("+91-09876543210") == "919876543210"
    assert is_valid_phone("9876543210") is True
    assert is_valid_phone("99510221531") is False  # 11-digit typo


def test_900_customers_six_batches_of_150(client, admin_headers, owner_headers):
    # Generate 902 customers: 1..900 across Mon-Sat + 2 overflow rows (901..902)
    # Include multi-number strings, invalid phones, a cross-batch duplicate (200 == 001), and a Friday within-batch duplicate (612 == 611)
    lines = ["Customer Name,Phone Number"]
    for i in range(1, 903):
        if i == 5:
            phone = "9848071959, 9347883255"  # 2 numbers -> takes first
        elif i == 10:
            phone = "99510221531"  # invalid 11-digit in Monday batch
        elif i == 200:
            phone = f"9{800000001:09d}"  # cross-batch duplicate of Party 001 (Monday)
        elif i == 610:
            phone = "12345"  # invalid short in Friday batch
        elif i == 612:
            phone = f"9{800000611:09d}"  # within-batch duplicate of Party 611 (Friday)
        else:
            phone = f"9{800000000 + i:09d}"
        lines.append(f"Party {i:03d},{phone}")

    csv_bytes = "\n".join(lines).encode("utf-8")

    # Owner cannot import customers (RBAC)
    owner_up = client.post(
        "/api/batches/import",
        files={"file": ("customers_902.csv", csv_bytes, "text/csv")},
        headers=owner_headers,
    )
    assert owner_up.status_code == 403

    # Admin imports 902 customers
    res = client.post(
        "/api/batches/import",
        files={"file": ("customers_902.csv", csv_bytes, "text/csv")},
        headers=admin_headers,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["imported_count"] == 902
    assert data["total_customers_in_db"] == 902

    # Re-importing same file must NOT create duplicates
    res_dup = client.post(
        "/api/batches/import",
        files={"file": ("customers_902.csv", csv_bytes, "text/csv")},
        headers=admin_headers,
    )
    assert res_dup.status_code == 200
    assert res_dup.json()["imported_count"] == 0
    assert res_dup.json()["skipped_duplicates"] == 902
    assert res_dup.json()["total_customers_in_db"] == 902

    # Verify all 6 weekday batches have EXACTLY 150 customers + global ranges
    overview_res = client.get("/api/batches", headers=owner_headers)
    assert overview_res.status_code == 200
    ov = overview_res.json()
    assert ov["total_customers_in_db"] == 902
    assert ov["unassigned_customers"] == 2
    assert len(ov["batches"]) == 6

    for idx, day in enumerate(BATCH_DAYS):
        card = ov["batches"][idx]
        assert card["batch_day"] == day
        assert card["total_customers"] == 150
        assert card["global_start"] == idx * 150 + 1
        assert card["global_end"] == (idx + 1) * 150
        assert card["first_customer_name"] == f"Party {idx * 150 + 1:03d}"
        assert card["last_customer_name"] == f"Party {(idx + 1) * 150:03d}"
        assert len(card["sample_recipients"]) == 3

    # Verify Monday (#1..#150) has 149 valid, 1 invalid, 0 duplicate
    mon_res = client.get("/api/batches/MONDAY/recipients", headers=owner_headers).json()
    assert mon_res["total_customers"] == 150
    assert mon_res["valid_customers"] == 149
    assert mon_res["invalid_customers"] == 1
    assert mon_res["duplicate_customers"] == 0
    assert mon_res["recipients"][4]["original_mobile"] == "9848071959"
    assert mon_res["recipients"][9]["validation_status"] == "INVALID_PHONE"

    # Verify Tuesday (#151..#300) catches cross-batch duplicate Party 200 (index 49)
    tue_res = client.get("/api/batches/TUESDAY/recipients", headers=owner_headers).json()
    assert tue_res["total_customers"] == 150
    assert tue_res["duplicate_customers"] == 1
    assert tue_res["valid_customers"] == 149
    assert tue_res["recipients"][49]["customer_name"] == "Party 200"
    assert tue_res["recipients"][49]["validation_status"] == "DUPLICATE"
    assert "MONDAY" in (tue_res["recipients"][49]["duplicate_reason"] or "").upper()

    # Verify Friday (#601..#750) catches BOTH invalid Party 610 and within-batch duplicate Party 612
    fri_res = client.get("/api/batches/FRIDAY/recipients", headers=owner_headers).json()
    assert fri_res["total_customers"] == 150
    assert fri_res["invalid_customers"] == 1
    assert fri_res["duplicate_customers"] == 1
    assert fri_res["valid_customers"] == 148
    assert fri_res["recipients"][10]["validation_status"] == "VALID"
    assert fri_res["recipients"][11]["validation_status"] == "DUPLICATE"
    assert fri_res["recipients"][11]["global_position"] == 612

    # Verify UNASSIGNED overflow tab returns 2 rows
    un_res = client.get("/api/batches/UNASSIGNED/recipients", headers=owner_headers).json()
    assert un_res["total_customers"] == 2
    assert un_res["recipients"][0]["customer_name"] == "Party 901"

    # Verify ISSUES cleanup view aggregates all duplicates and invalid rows across Mon-Sat
    issues_res = client.get("/api/batches/ISSUES/recipients", headers=admin_headers).json()
    assert issues_res["total_customers"] >= 4
    assert all(r["validation_status"] != "VALID" for r in issues_res["recipients"])
    assert any(r["batch_day"] == "FRIDAY" and r["global_position"] == 612 for r in issues_res["recipients"])
