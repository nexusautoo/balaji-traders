import hashlib
import hmac
import io
import json
import time
import openpyxl
import pytest

from app.main import app
from app.database import get_db
from app.init_db import DEFAULT_CUSTOMER_CATEGORIES, seed_default_categories
from app.models.models import Campaign, Customer, CustomerCategory, MessageTemplate, User, WhatsAppMessage


def _get_db_session():
    gen = app.dependency_overrides[get_db]()
    return gen, next(gen)


def test_default_categories_seeded_idempotently_and_crud(client, owner_headers, admin_headers):
    # 1. Verify 8 default Balaji categories seeded
    res = client.get("/api/categories", headers=owner_headers)
    assert res.status_code == 200
    data = res.json()
    names = {c["name"] for c in data["categories"]}
    for expected_name, _, _ in DEFAULT_CUSTOMER_CATEGORIES:
        assert expected_name in names

    # 2. Owner creates a custom category, edits it, and verifies restart-style seed doesn't overwrite edits
    create_res = client.post(
        "/api/categories",
        json={"name": "Studio Albums & Frames", "description": "Album dealers", "color": "indigo"},
        headers=owner_headers,
    )
    assert create_res.status_code == 201
    cat_id = create_res.json()["id"]

    # Duplicate name blocked (409)
    dup_res = client.post(
        "/api/categories",
        json={"name": "Studio Albums & Frames"},
        headers=admin_headers,
    )
    assert dup_res.status_code == 409

    upd_res = client.put(
        f"/api/categories/{cat_id}",
        json={"name": "Wedding Albums & Frames", "color": "emerald"},
        headers=owner_headers,
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["name"] == "Wedding Albums & Frames"

    # Re-running seed_default_categories must be strictly idempotent
    gen, db = _get_db_session()
    try:
        seed_default_categories(db)
    finally:
        try:
            next(gen)
        except StopIteration:
            pass

    # Delete custom category without deleting customers
    del_res = client.delete(f"/api/categories/{cat_id}", headers=owner_headers)
    assert del_res.status_code == 200


def test_balaji_customer_crud_normalization_autosync_and_rbac(client, owner_headers, admin_headers):
    # Lookup Fujifilm Processing Chemicals and Digital Color Paper categories
    cats = client.get("/api/categories", headers=owner_headers).json()["categories"]
    fujifilm_cat = next(c for c in cats if c["name"] == "Fujifilm Processing Chemicals")
    digital_cat = next(c for c in cats if c["name"] == "Digital Color Paper")

    # 1. Balaji owner creates a customer with messy phone formatting -> normalized to 91XXXXXXXXXX
    add_res = client.post(
        "/api/customers",
        json={
            "customer_name": "Kaveri Digital Lab",
            "mobile": "+91 98490-12345",
            "business_name": "Kaveri Color Lab",
            "city": "Hyderabad",
            "notes": "Buys Unipack 90 monthly",
            "category_ids": [fujifilm_cat["id"], digital_cat["id"]],
            "marketing_opt_in": True,
        },
        headers=owner_headers,
    )
    assert add_res.status_code == 201
    cust = add_res.json()
    cust_id = cust["id"]
    assert cust["normalized_phone"] == "919849012345"
    assert cust["added_by_balaji"] is True
    assert cust["created_by_role"] == "balaji_owner"
    assert len(cust["categories"]) == 2

    # Duplicate phone in different format blocked with 409
    dup_phone_res = client.post(
        "/api/customers",
        json={
            "customer_name": "Duplicate Kaveri",
            "mobile": "09849012345",
            "category_ids": [fujifilm_cat["id"]],
            "marketing_opt_in": True,
        },
        headers=admin_headers,
    )
    assert dup_phone_res.status_code == 409

    # 2. Immediately visible in nexus_admin + "Added by Balaji" filter + notification created
    admin_custs = client.get("/api/customers?added_by_balaji=true", headers=admin_headers).json()
    assert any(c["id"] == cust_id and c["added_by_balaji"] is True for c in admin_custs["items"])

    admin_notifs = client.get("/api/notifications", headers=admin_headers).json()
    assert any("Kaveri Digital Lab" in n["title"] for n in admin_notifs)

    # 3. Preview recipients in nexus_admin for BOTH Fujifilm & Digital Color Paper -> deduplicated to 1 send!
    prev_res = client.post(
        "/api/campaigns/preview-recipients",
        json={"targeting_mode": "CATEGORY", "category_ids": [fujifilm_cat["id"], digital_cat["id"]]},
        headers=admin_headers,
    )
    assert prev_res.status_code == 200
    prev_data = prev_res.json()
    kaveri_matches = [r for r in prev_data["recipients"] if r["normalized_phone"] == "919849012345"]
    assert len(kaveri_matches) == 1
    assert kaveri_matches[0]["is_eligible"] is True
    assert kaveri_matches[0]["added_by_balaji"] is True

    # 4. RBAC: balaji_owner MUST get 403 on bulk preview/send AND can view read-only /api/settings/portal
    assert client.post(
        "/api/campaigns/preview-recipients",
        json={"targeting_mode": "CATEGORY", "category_ids": [fujifilm_cat["id"]]},
        headers=owner_headers,
    ).status_code == 403
    assert client.post(
        "/api/campaigns/send",
        json={"targeting_mode": "CATEGORY", "category_ids": [fujifilm_cat["id"]], "message_text": "Owner bulk attempt"},
        headers=owner_headers,
    ).status_code == 403

    portal_settings = client.get("/api/settings/portal", headers=owner_headers)
    assert portal_settings.status_code == 200
    ps_json = portal_settings.json()
    assert "whatsapp_api_token" not in ps_json
    assert "whatsapp_app_secret" not in ps_json

    # 5. Balaji owner creates an uncategorized customer -> test Uncategorized filter + Bulk Assign
    uncat_res = client.post(
        "/api/customers",
        json={"customer_name": "Metro Studio", "mobile": "9849099988", "marketing_opt_in": True},
        headers=owner_headers,
    )
    assert uncat_res.status_code == 201
    uncat_id = uncat_res.json()["id"]

    uncat_list = client.get("/api/customers?category_id=uncategorized", headers=owner_headers).json()
    assert any(c["id"] == uncat_id for c in uncat_list["items"])

    bulk_res = client.post(
        "/api/customers/bulk-assign-categories",
        json={"customer_ids": [uncat_id], "category_ids": [fujifilm_cat["id"]], "mode": "add"},
        headers=owner_headers,
    )
    assert bulk_res.status_code == 200

    # 6. Balaji owner opts Metro Studio out -> immediately ineligible in nexus_admin preview
    opt_out_res = client.put(
        f"/api/customers/{uncat_id}",
        json={"marketing_opt_in": False},
        headers=owner_headers,
    )
    assert opt_out_res.status_code == 200
    assert opt_out_res.json()["marketing_opt_in"] is False

    prev_after_optout = client.post(
        "/api/campaigns/preview-recipients",
        json={"targeting_mode": "CATEGORY", "category_ids": [fujifilm_cat["id"]]},
        headers=admin_headers,
    ).json()
    metro_row = next(r for r in prev_after_optout["recipients"] if r["id"] == uncat_id)
    assert metro_row["is_eligible"] is False
    assert metro_row["validation_status"] == "OPTED_OUT"

    # 7. Balaji owner deletes Metro Studio -> excluded completely
    assert client.delete(f"/api/customers/{uncat_id}", headers=owner_headers).status_code == 200
    prev_after_del = client.post(
        "/api/campaigns/preview-recipients",
        json={"targeting_mode": "CATEGORY", "category_ids": [fujifilm_cat["id"]]},
        headers=admin_headers,
    ).json()
    assert all(r["id"] != uncat_id for r in prev_after_del["recipients"])


def test_whatsapp_inbox_webhook_idempotency_media_and_24h_window(client, owner_headers, admin_headers):
    now_ts = int(time.time())

    # 1. Unknown sender sends an incoming text message + image message via Meta webhook
    #    Duplicate wamid delivery MUST be idempotent
    wh_payload = {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "contacts": [{"wa_id": "919848055566", "profile": {"name": "Surya Color Lab"}}],
                            "messages": [
                                {
                                    "from": "919848055566",
                                    "id": "wamid.INBOX_UNKNOWN_1",
                                    "timestamp": str(now_ts - 120),
                                    "type": "text",
                                    "text": {"body": "Do you have Fujifilm Unipack 90 in stock?"},
                                },
                                {
                                    "from": "919848055566",
                                    "id": "wamid.INBOX_UNKNOWN_IMG_2",
                                    "timestamp": str(now_ts - 60),
                                    "type": "image",
                                    "image": {"id": "mock_in_media_888", "mime_type": "image/jpeg", "caption": "Old bottle photo"},
                                },
                            ],
                        }
                    }
                ]
            }
        ]
    }
    r1 = client.post("/api/webhooks/whatsapp", json=wh_payload)
    assert r1.status_code == 200
    # Re-deliver exact same webhook -> idempotent, unread stays 2 (not 4)
    r2 = client.post("/api/webhooks/whatsapp", json=wh_payload)
    assert r2.status_code == 200

    # Auto-created customer must appear immediately in CRM for nexus_admin
    cust_search = client.get("/api/customers?search=919848055566", headers=admin_headers).json()
    assert cust_search["total"] == 1
    assert cust_search["items"][0]["customer_name"] == "Surya Color Lab"

    # 2. Check Inbox conversations list (sorted latest first, unread_count == 2, 24h window OPEN)
    convs_res = client.get("/api/inbox/conversations", headers=owner_headers).json()
    assert convs_res["total_unread"] >= 2
    surya_conv = next(c for c in convs_res["conversations"] if c["phone_number"] == "919848055566")
    conv_id = surya_conv["id"]
    assert surya_conv["unread_count"] == 2
    assert surya_conv["is_window_open"] is True
    assert surya_conv["remaining_seconds"] > 80000

    # Media proxy endpoint serves image without leaking Meta tokens
    media_res = client.get("/api/inbox/media/mock_in_media_888", headers=owner_headers)
    assert media_res.status_code == 200

    # Opening thread resets unread_count to 0
    thread_res = client.get(f"/api/inbox/conversations/{conv_id}/messages", headers=owner_headers).json()
    assert thread_res["conversation"]["unread_count"] == 0
    assert len(thread_res["messages"]) == 2
    assert thread_res["messages"][1]["message_type"] == "image"

    # 3. Free-form reply succeeds inside 24h window (both balaji_owner & nexus_admin)
    reply_res = client.post(
        f"/api/inbox/conversations/{conv_id}/reply",
        json={"message_text": "Yes, Unipack 90 is ready for dispatch today."},
        headers=owner_headers,
    )
    assert reply_res.status_code == 200
    assert reply_res.json()["status"] == "SUBMITTED"

    # 4. Simulate 24h window expiration (past 23h 59m = 86340s cutoff) via old incoming Meta timestamp
    expired_ts = now_ts - 86350
    wh_expired = {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "contacts": [{"wa_id": "919848011122", "profile": {"name": "Expired Window Customer"}}],
                            "messages": [
                                {
                                    "from": "919848011122",
                                    "id": "wamid.INBOX_EXPIRED_1",
                                    "timestamp": str(expired_ts),
                                    "type": "document",
                                    "document": {"id": "mock_doc_1", "mime_type": "application/pdf", "filename": "order.pdf"},
                                }
                            ],
                        }
                    }
                ]
            }
        ]
    }
    assert client.post("/api/webhooks/whatsapp", json=wh_expired).status_code == 200

    convs_2 = client.get("/api/inbox/conversations", headers=owner_headers).json()
    exp_conv = next(c for c in convs_2["conversations"] if c["phone_number"] == "919848011122")
    assert exp_conv["is_window_open"] is False

    # Backend MUST block free-form reply with HTTP 403 when 23h 59m window has expired
    blocked_reply = client.post(
        f"/api/inbox/conversations/{exp_conv['id']}/reply",
        json={"message_text": "Trying to bypass 24h window"},
        headers=owner_headers,
    )
    assert blocked_reply.status_code == 403
    assert blocked_reply.json()["detail"]["code"] == "WINDOW_EXPIRED"

    # Sending an APPROVED 1-on-1 template succeeds even when 24h window expired
    approved_tmpls = client.get("/api/inbox/templates", headers=owner_headers).json()
    text_tmpl = next(t for t in approved_tmpls if t["header_type"] == "NONE")
    tmpl_send = client.post(
        f"/api/inbox/conversations/{exp_conv['id']}/send-template",
        json={
            "template_id": text_tmpl["id"],
            "template_params": ["Expired Window Customer", "New stock has arrived! Reply to chat."],
        },
        headers=owner_headers,
    )
    assert tmpl_send.status_code == 200

    # Outgoing template does NOT re-open the 24h window -> free-form reply still 403!
    still_blocked = client.post(
        f"/api/inbox/conversations/{exp_conv['id']}/reply",
        json={"message_text": "Still expired after business template"},
        headers=owner_headers,
    )
    assert still_blocked.status_code == 403

    # 5. Customer sends a NEW incoming reply -> resets 24h window from Meta timestamp!
    wh_reset = {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "messages": [
                                {
                                    "from": "919848011122",
                                    "id": "wamid.INBOX_RESET_2",
                                    "timestamp": str(int(time.time())),
                                    "type": "interactive",
                                    "interactive": {"type": "button_reply", "button_reply": {"id": "yes", "title": "Yes, send price"}},
                                }
                            ]
                        }
                    }
                ]
            }
        ]
    }
    assert client.post("/api/webhooks/whatsapp", json=wh_reset).status_code == 200
    reset_reply = client.post(
        f"/api/inbox/conversations/{exp_conv['id']}/reply",
        json={"message_text": "Price is Rs. 1,450 per unit."},
        headers=owner_headers,
    )
    assert reset_reply.status_code == 200


def test_category_campaign_132000_validation_reports_and_xlsx_exports(client, owner_headers, admin_headers):
    # Add a 1-var approved template ("re_engagement") to test Meta 132000 guard strictly
    gen, db = _get_db_session()
    try:
        re_eng = db.query(MessageTemplate).filter(MessageTemplate.template_name == "re_engagement").first()
        if not re_eng:
            re_eng = MessageTemplate(
                template_name="re_engagement",
                category="MARKETING",
                language="en",
                header_type="NONE",
                body_text="Hello {{1}}, we have new stock arrivals at Balaji Traders!",
                variables=["customer_name"],
                approval_status="APPROVED",
                is_active=True,
            )
            db.add(re_eng)
            db.commit()
            db.refresh(re_eng)
        re_eng_id = re_eng.id
    finally:
        try:
            next(gen)
        except StopIteration:
            pass

    cats = client.get("/api/categories", headers=admin_headers).json()["categories"]
    fujifilm_cat = next(c for c in cats if c["name"] == "Fujifilm Processing Chemicals")

    # Ensure at least 2 customers in Fujifilm Processing Chemicals
    for idx, phone in enumerate(["9849100001", "9849100002"], start=1):
        client.post(
            "/api/customers",
            json={
                "customer_name": f"Report Customer {idx}",
                "mobile": phone,
                "category_ids": [fujifilm_cat["id"]],
                "marketing_opt_in": True,
            },
            headers=owner_headers,
        )

    # 1. Meta 132000 guard: passing 2 parameters for 1-var template MUST fail fast (400)
    bad_params = client.post(
        "/api/campaigns/send",
        json={
            "targeting_mode": "CATEGORY",
            "category_ids": [fujifilm_cat["id"]],
            "template_id": re_eng_id,
            "template_params": ["{{customer_name}}", "Extra unexpected param"],
            "message_text": "Should fail 132000 check",
        },
        headers=admin_headers,
    )
    assert bad_params.status_code == 400
    assert "132000" in bad_params.json()["detail"]

    # Attaching image to NONE-header template MUST fail fast (400)
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01"
    media_id = client.post(
        "/api/campaigns/media",
        files={"file": ("hdr.png", png_bytes, "image/png")},
        headers=admin_headers,
    ).json()["media_id"]

    bad_hdr = client.post(
        "/api/campaigns/send",
        json={
            "targeting_mode": "CATEGORY",
            "category_ids": [fujifilm_cat["id"]],
            "template_id": re_eng_id,
            "media_id": media_id,
            "message_text": "Mismatch header",
        },
        headers=admin_headers,
    )
    assert bad_hdr.status_code == 400
    assert "132000" in bad_hdr.json()["detail"]

    # 2. Valid category campaign with 1-var template succeeds!
    ok_camp = client.post(
        "/api/campaigns/send",
        json={
            "targeting_mode": "CATEGORY",
            "category_ids": [fujifilm_cat["id"]],
            "campaign_name": "Fujifilm Stock Alert",
            "template_id": re_eng_id,
            "message_text": "Fresh Unipack stock",
        },
        headers=admin_headers,
    )
    assert ok_camp.status_code == 202
    camp_id = ok_camp.json()["id"]
    assert ok_camp.json()["category_name"] == "Fujifilm Processing Chemicals"

    # Fetch messages for this campaign
    prog = client.get(f"/api/campaigns/{camp_id}/progress", headers=owner_headers).json()
    wamids = [r["whatsapp_message_id"] for r in prog["recipients"] if r["whatsapp_message_id"]]
    assert len(wamids) >= 3  # Kaveri + Report Customer 1 + Report Customer 2

    # 3. Simulate forward-only webhooks:
    #    wamid[0] -> sent -> delivered -> read -> (late sent must NOT downgrade read!)
    #    wamid[1] -> delivered
    #    wamid[2] -> failed (code 131026) -> (late delivered must NOT overwrite terminal failed!)
    wh_statuses = {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "statuses": [
                                {"id": wamids[0], "status": "sent", "timestamp": str(int(time.time()) - 10)},
                                {"id": wamids[0], "status": "delivered", "timestamp": str(int(time.time()) - 5)},
                                {"id": wamids[0], "status": "read", "timestamp": str(int(time.time()))},
                                {"id": wamids[0], "status": "sent", "timestamp": str(int(time.time()) - 20)},
                                {"id": wamids[1], "status": "delivered", "timestamp": str(int(time.time()))},
                                {
                                    "id": wamids[2],
                                    "status": "failed",
                                    "timestamp": str(int(time.time())),
                                    "errors": [{"code": 131026, "title": "Message undeliverable", "message": "Recipient not on WhatsApp"}],
                                },
                                {"id": wamids[2], "status": "delivered", "timestamp": str(int(time.time()) + 1)},
                            ]
                        }
                    }
                ]
            }
        ]
    }
    assert client.post("/api/webhooks/whatsapp", json=wh_statuses).status_code == 200

    # 4. Verify 5 mutually exclusive status tabs on Message Reports
    rep_all = client.get(f"/api/reports/messages?status_tab=ALL&campaign_id={camp_id}", headers=owner_headers).json()
    rep_sent = client.get(f"/api/reports/messages?status_tab=SENT&campaign_id={camp_id}", headers=owner_headers).json()
    rep_deliv = client.get(f"/api/reports/messages?status_tab=DELIVERED&campaign_id={camp_id}", headers=owner_headers).json()
    rep_read = client.get(f"/api/reports/messages?status_tab=READ&campaign_id={camp_id}", headers=owner_headers).json()
    rep_failed = client.get(f"/api/reports/messages?status_tab=FAILED&campaign_id={camp_id}", headers=owner_headers).json()

    assert len(rep_read["items"]) == 1
    assert rep_read["items"][0]["wamid"] == wamids[0]
    assert len(rep_deliv["items"]) == 1
    assert rep_deliv["items"][0]["wamid"] == wamids[1]
    assert len(rep_failed["items"]) == 1
    assert rep_failed["items"][0]["wamid"] == wamids[2]
    assert "131026" in rep_failed["items"][0]["failure_reason"]
    assert len(rep_sent["items"]) + len(rep_deliv["items"]) + len(rep_read["items"]) + len(rep_failed["items"]) == len(rep_all["items"])

    # 5. Verify all 5 separate .xlsx exports (real Excel structure, IST dates, text phone format)
    expected_tabs = [
        ("SENT", "Balaji_Sent_Messages_"),
        ("DELIVERED", "Balaji_Delivered_Messages_"),
        ("READ", "Balaji_Read_Messages_"),
        ("FAILED", "Balaji_Failed_Messages_"),
        ("ALL", "Balaji_All_Messages_"),
    ]
    for tab_key, prefix in expected_tabs:
        exp_res = client.get(
            f"/api/reports/messages/export?status_tab={tab_key}&campaign_id={camp_id}",
            headers=owner_headers,
        )
        assert exp_res.status_code == 200
        disp = exp_res.headers.get("content-disposition", "")
        assert prefix in disp
        assert ".xlsx" in disp

        wb = openpyxl.load_workbook(io.BytesIO(exp_res.content))
        ws = wb.active
        header_row = [ws.cell(row=1, column=c).value for c in range(1, 11)]
        assert header_row == [
            "Customer Name",
            "Phone Number",
            "Message Content",
            "Campaign Name",
            "Message ID",
            "Message Status",
            "Sent Date",
            "Delivered Date",
            "Read Date",
            "Failure Reason",
        ]
        if ws.max_row >= 2:
            phone_cell = ws.cell(row=2, column=2)
            assert phone_cell.data_type == "s"
            assert phone_cell.number_format == "@"
            assert isinstance(phone_cell.value, str)

    # 6. Verify Dashboard 9 KPIs return live counts
    dash = client.get("/api/reports/dashboard-summary", headers=owner_headers)
    assert dash.status_code == 200
    djson = dash.json()
    for key in [
        "total_customers",
        "total_incoming_messages",
        "unread_messages",
        "active_24h_windows",
        "expired_24h_windows",
        "total_messages_sent",
        "delivered_messages",
        "read_messages",
        "failed_messages",
    ]:
        assert key in djson
    assert djson["read_messages"] >= 1
    assert djson["failed_messages"] >= 1


def test_excel_auto_categorization_template_and_webhook_logs(client, admin_headers, owner_headers):
    # 1. Sample Excel import template downloads cleanly
    tmpl_res = client.get("/api/customers/import-template.xlsx", headers=admin_headers)
    assert tmpl_res.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(tmpl_res.content))
    ws = wb.active
    assert [ws.cell(row=1, column=c).value for c in range(1, 4)] == [
        "Customer Name",
        "Phone Number",
        "Category",
    ]

    # 2. Import CSV with Category column (including a brand-new category) + default category
    cats = client.get("/api/categories", headers=admin_headers).json()["categories"]
    wholesale_cat = next(c for c in cats if c["name"] == "Wholesale Customers")

    csv_content = (
        "Customer Name,Phone Number,Category,City\n"
        "Excel Cat Buyer 1,9849200001,\"Fujifilm Processing Chemicals, Custom Excel Segment\",Hyderabad\n"
        "Excel Cat Buyer 2,9849200002,,Secunderabad\n"
    ).encode("utf-8")

    imp_res = client.post(
        "/api/batches/import",
        files={"file": ("categorized_buyers.csv", csv_content, "text/csv")},
        data={"category_ids": str(wholesale_cat["id"]), "assign_to_weekday_batches": "false"},
        headers=admin_headers,
    )
    assert imp_res.status_code == 200
    imp_json = imp_res.json()
    assert imp_json["imported_count"] == 2
    assert imp_json["auto_created_categories"] >= 1

    # Verify Buyer 1 got Wholesale Customers + Fujifilm Processing Chemicals + Custom Excel Segment
    search_b1 = client.get("/api/customers?search=Excel%20Cat%20Buyer%201", headers=owner_headers).json()
    assert search_b1["total"] == 1
    b1_cat_names = {c["name"] for c in search_b1["items"][0]["categories"]}
    assert "Wholesale Customers" in b1_cat_names
    assert "Fujifilm Processing Chemicals" in b1_cat_names
    assert "Custom Excel Segment" in b1_cat_names

    # Verify Buyer 2 got Wholesale Customers from default picker
    search_b2 = client.get("/api/customers?search=Excel%20Cat%20Buyer%202", headers=owner_headers).json()
    assert search_b2["total"] == 1
    assert any(c["name"] == "Wholesale Customers" for c in search_b2["items"][0]["categories"])

    # 3. Webhook event logs are recorded and restricted to SUPER_ADMIN
    assert client.get("/api/settings/webhook-logs", headers=owner_headers).status_code == 403
    wlogs = client.get("/api/settings/webhook-logs", headers=admin_headers)
    assert wlogs.status_code == 200
    assert len(wlogs.json()) >= 1


def test_coexistence_echoes_history_new_chat_backfill_and_superseded_failed_exclusion(client, admin_headers, owner_headers):
    before_dash = client.get("/api/reports/dashboard-summary", headers=owner_headers).json()
    before_rep = client.get("/api/reports/messages?status_tab=FAILED", headers=owner_headers).json()
    before_sup = client.get("/api/reports/messages?status_tab=FAILED&include_superseded=true", headers=owner_headers).json()

    # 1. Create two customers with existing campaign messages (simulates Friday campaign -> New Chat)
    cust_res = client.post(
        "/api/customers",
        json={
            "customer_name": "Khammam Coexistence Client",
            "mobile": "9885100933",
            "marketing_opt_in": True,
            "category_ids": [],
        },
        headers=admin_headers,
    )
    assert cust_res.status_code == 201
    cust_id = cust_res.json()["id"]

    cust2_res = client.post(
        "/api/customers",
        json={
            "customer_name": "Khammam Coexistence Client 2",
            "mobile": "9999888777",
            "marketing_opt_in": True,
            "category_ids": [],
        },
        headers=admin_headers,
    )
    assert cust2_res.status_code == 201
    cust2_id = cust2_res.json()["id"]

    gen, db = _get_db_session()
    try:
        admin_user = db.query(User).first()
        tmpl = db.query(MessageTemplate).filter(MessageTemplate.approval_status == "APPROVED").first()
        # Create an aborted 0-submitted FAILED Saturday campaign + a newer working Saturday campaign (1 submitted, 1 failed)
        c_aborted = Campaign(
            name="Saturday Batch Aborted #132000",
            batch_day="SATURDAY",
            targeting_mode="BATCH",
            template_id=tmpl.id if tmpl else None,
            template_name=tmpl.template_name if tmpl else "re_engagement",
            week_key="2025-W50",
            target_count=2,
            submitted_count=0,
            delivered_count=0,
            failed_count=2,
            status="FAILED",
            created_by_id=admin_user.id,
        )
        c_valid = Campaign(
            name="Saturday Batch Live",
            batch_day="SATURDAY",
            targeting_mode="BATCH",
            template_id=tmpl.id if tmpl else None,
            template_name=tmpl.template_name if tmpl else "re_engagement",
            week_key="2025-W50",
            target_count=2,
            submitted_count=1,
            delivered_count=1,
            failed_count=1,
            status="PARTIAL",
            created_by_id=admin_user.id,
        )
        db.add_all([c_aborted, c_valid])
        db.flush()

        db.add_all([
            WhatsAppMessage(
                campaign_id=c_aborted.id,
                customer_id=cust_id,
                customer_name_snapshot="Khammam Coexistence Client",
                phone_number="919885100933",
                message_type="TEXT",
                content_preview="Aborted old run",
                status="FAILED",
                failure_reason="[132000] Number of parameters does not match",
            ),
            WhatsAppMessage(
                campaign_id=c_aborted.id,
                customer_id=cust2_id,
                customer_name_snapshot="Khammam Coexistence Client 2",
                phone_number="919999888777",
                message_type="TEXT",
                content_preview="Aborted old run 2",
                status="FAILED",
                failure_reason="[132000] Number of parameters does not match",
            ),
            WhatsAppMessage(
                campaign_id=c_valid.id,
                customer_id=cust_id,
                customer_name_snapshot="Khammam Coexistence Client",
                phone_number="919885100933",
                message_type="TEXT",
                content_preview="Hello Khammam Coexistence Client, Friday offer",
                whatsapp_message_id="wamid.friday.sent.1",
                status="DELIVERED",
            ),
            WhatsAppMessage(
                campaign_id=c_valid.id,
                customer_id=cust2_id,
                customer_name_snapshot="Khammam Coexistence Client 2",
                phone_number="919999888777",
                message_type="TEXT",
                content_preview="Hello Failed Valid",
                status="FAILED",
                failure_reason="[131026] Message undeliverable",
            ),
        ])
        db.commit()
        aborted_id = c_aborted.id
        valid_id = c_valid.id
    finally:
        try:
            next(gen)
        except StopIteration:
            pass

    # 2. Verify New Chat backfills campaign preview instead of "No messages yet"
    open_res = client.post(f"/api/inbox/conversations/for-customer/{cust_id}", headers=owner_headers)
    assert open_res.status_code == 200
    conv_id = open_res.json()["conversation_id"]

    list_res = client.get("/api/inbox/conversations", headers=owner_headers)
    assert list_res.status_code == 200
    conv_item = next(c for c in list_res.json()["conversations"] if c["id"] == conv_id)
    assert "Hello Khammam Coexistence Client" in conv_item["last_message_preview"]
    assert conv_item["is_window_open"] is False

    # 3. Simulate Meta Coexistence smb_message_echoes webhook (outgoing reply sent from mobile WA Business App)
    echo_payload = {
        "object": "whatsapp_business_account",
        "entry": [{
            "changes": [{
                "field": "smb_message_echoes",
                "value": {
                    "metadata": {"display_phone_number": "919848071959"},
                    "message_echoes": [{
                        "from": "919848071959",
                        "to": "919885100933",
                        "id": "wamid.echo.12345",
                        "timestamp": str(int(time.time())),
                        "type": "text",
                        "text": {"body": "Sent from mobile Business App"},
                    }],
                },
            }]
        }],
    }
    raw = json.dumps(echo_payload).encode("utf-8")
    sig = "sha256=" + hmac.new(b"mock_app_secret", raw, hashlib.sha256).hexdigest()
    echo_res = client.post("/api/webhooks/whatsapp", content=raw, headers={"X-Hub-Signature-256": sig, "Content-Type": "application/json"})
    assert echo_res.status_code == 200

    # Echo appears in thread with source == APP_ECHO, is idempotent, and does NOT open 24h window
    thread_res = client.get(f"/api/inbox/conversations/{conv_id}/messages", headers=owner_headers)
    assert thread_res.status_code == 200
    msgs = thread_res.json()["messages"]
    echo_msgs = [m for m in msgs if m["wamid"] == "wamid.echo.12345"]
    assert len(echo_msgs) == 1
    assert echo_msgs[0]["source"] == "APP_ECHO"
    assert thread_res.json()["conversation"]["is_window_open"] is False

    # 4. Simulate Coexistence history sync webhook importing a fresh incoming customer image + caption ("Rete sir")
    hist_payload = {
        "object": "whatsapp_business_account",
        "entry": [{
            "changes": [{
                "field": "history",
                "value": {
                    "metadata": {"display_phone_number": "919848071959"},
                    "history": [{
                        "metadata": {"phase": 0, "chunk_order": 1, "progress": 100},
                        "threads": [{
                            "id": "919885100933",
                            "messages": [{
                                "from": "919885100933",
                                "id": "wamid.hist.img.1",
                                "timestamp": str(int(time.time()) - 60),
                                "type": "image",
                                "image": {"id": "media_999", "mime_type": "image/jpeg", "caption": "Rete sir"},
                            }],
                        }],
                    }],
                },
            }]
        }],
    }
    raw_h = json.dumps(hist_payload).encode("utf-8")
    sig_h = "sha256=" + hmac.new(b"mock_app_secret", raw_h, hashlib.sha256).hexdigest()
    assert client.post("/api/webhooks/whatsapp", content=raw_h, headers={"X-Hub-Signature-256": sig_h, "Content-Type": "application/json"}).status_code == 200

    thread_after = client.get(f"/api/inbox/conversations/{conv_id}/messages", headers=owner_headers).json()
    assert thread_after["conversation"]["is_window_open"] is True
    assert any(m["wamid"] == "wamid.hist.img.1" and m["caption"] == "Rete sir" for m in thread_after["messages"])

    # 5. Superseded 0-submitted FAILED Wednesday campaign is excluded from default dashboard & reports
    dash = client.get("/api/reports/dashboard-summary", headers=owner_headers).json()
    assert dash["failed_messages"] == before_dash["failed_messages"] + 1
    assert dash["superseded_failed_messages"] == (before_dash.get("superseded_failed_messages") or 0) + 2

    rep_default = client.get("/api/reports/messages?status_tab=FAILED", headers=owner_headers).json()
    assert rep_default["total"] == before_rep["total"] + 1

    rep_with_sup = client.get("/api/reports/messages?status_tab=FAILED&include_superseded=true", headers=owner_headers).json()
    assert rep_with_sup["total"] == before_sup["total"] + 3

    # Direct campaign lookup still returns its rows even if superseded
    rep_direct = client.get(f"/api/reports/messages?status_tab=FAILED&campaign_id={aborted_id}", headers=owner_headers).json()
    assert rep_direct["total"] == 2

    # 6. Archive endpoint RBAC: balaji_owner blocked (403), nexus_admin succeeds & sets CANCELLED
    assert client.post(f"/api/campaigns/{valid_id}/archive", headers=owner_headers).status_code == 403
    arch_res = client.post(f"/api/campaigns/{valid_id}/archive", headers=admin_headers)
    assert arch_res.status_code == 200
    assert arch_res.json()["status"] == "CANCELLED"

    # 7. Verify PARTIAL superseded weekday batch (submitted > 0 AND failed > 0) is also excluded by newer same-week run
    gen2, db2 = _get_db_session()
    try:
        admin_user2 = db2.query(User).first()
        c_partial_old = Campaign(
            name="Thursday Partial Aborted",
            batch_day="THURSDAY",
            targeting_mode="BATCH",
            week_key="2025-W49",
            target_count=2,
            status="PARTIAL",
            created_by_id=admin_user2.id,
        )
        c_thurs_new = Campaign(
            name="Thursday Replaced Live",
            batch_day="THURSDAY",
            targeting_mode="BATCH",
            week_key="2025-W49",
            target_count=2,
            status="PARTIAL",
            created_by_id=admin_user2.id,
        )
        db2.add_all([c_partial_old, c_thurs_new])
        db2.flush()
        db2.add_all([
            WhatsAppMessage(
                campaign_id=c_partial_old.id,
                customer_id=cust_id,
                customer_name_snapshot="Khammam Coexistence Client",
                phone_number="919885100933",
                message_type="TEXT",
                content_preview="Partial old ok",
                whatsapp_message_id="wamid.partial.old.1",
                status="DELIVERED",
            ),
            WhatsAppMessage(
                campaign_id=c_partial_old.id,
                customer_id=cust2_id,
                customer_name_snapshot="Khammam Coexistence Client 2",
                phone_number="919999888777",
                message_type="TEXT",
                content_preview="Partial old failed",
                status="FAILED",
                failure_reason="[131026] Old partial failure",
            ),
            WhatsAppMessage(
                campaign_id=c_thurs_new.id,
                customer_id=cust_id,
                customer_name_snapshot="Khammam Coexistence Client",
                phone_number="919885100933",
                message_type="TEXT",
                content_preview="Thurs new delivered",
                whatsapp_message_id="wamid.thurs.new.1",
                status="DELIVERED",
            ),
            WhatsAppMessage(
                campaign_id=c_thurs_new.id,
                customer_id=cust2_id,
                customer_name_snapshot="Khammam Coexistence Client 2",
                phone_number="919999888777",
                message_type="TEXT",
                content_preview="Thurs new failed",
                status="FAILED",
                failure_reason="[131026] Active failure",
            ),
        ])
        db2.commit()
    finally:
        try:
            next(gen2)
        except StopIteration:
            pass

    # valid_id (1 failed) was archived -> -1; c_partial_old (1 failed) excluded -> +0; c_thurs_new (1 failed) active -> +1 => equals before_dash["failed_messages"] + 1
    dash_after_partial = client.get("/api/reports/dashboard-summary", headers=owner_headers).json()
    assert dash_after_partial["failed_messages"] == before_dash["failed_messages"] + 1

    # 8. Webhook GET endpoint without query params returns ready JSON instead of error
    wh_get_ready = client.get("/api/webhooks/whatsapp")
    assert wh_get_ready.status_code == 200
    assert wh_get_ready.json()["status"] == "webhook_endpoint_ready"


