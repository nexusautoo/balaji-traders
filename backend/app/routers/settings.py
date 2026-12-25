import datetime
from pathlib import Path
from typing import Dict, Optional
import httpx
from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db, backup_sqlite_database
from app.integrations.whatsapp_provider import (
    MetaWhatsAppCloudProvider,
    TemplateValidationError,
    is_valid_phone,
    normalize_phone_number,
    sanitize_template_param,
    validate_and_build_template_components,
)
from app.models.models import (
    SystemSetting,
    MessageTemplate,
    CampaignMedia,
    WhatsAppMessage,
    WebhookEventLog,
    User,
    AuditLog,
)
from app.runtime_config import (
    SECRET_SETTING_KEYS,
    _PLACEHOLDER_PHONE_IDS,
    _PLACEHOLDER_TOKENS,
    _PLACEHOLDER_WABA_IDS,
    check_whatsapp_readiness,
    get_effective_whatsapp_config,
    is_meta_app_secret_configured,
    is_meta_token_configured,
)
from app.security.auth import get_current_user, require_super_admin
from app.security.crypto import encrypt_secret

router = APIRouter(prefix="/settings", tags=["System Settings"])

ALLOWED_SETTING_KEYS = {
    "whatsapp_provider",
    "whatsapp_phone_number_id",
    "whatsapp_business_account_id",
    "whatsapp_api_token",
    "whatsapp_app_secret",
    "promo_text_template_name",
    "promo_image_template_name",
    "promo_template_language",
    "client_name",
    "client_owner",
    "vendor_name",
    "vendor_contact",
}


class SingleTestSendRequest(BaseModel):
    phone_number: str = Field(..., min_length=8, max_length=30)
    message_text: str = Field(..., min_length=1, max_length=1024)
    media_id: Optional[int] = None


@router.get("/portal")
def get_portal_readonly_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Read-only non-secret portal settings visible to both balaji_owner and nexus_admin."""
    cfg = get_effective_whatsapp_config(db)
    readiness_text = check_whatsapp_readiness(db, has_image=False)
    readiness_image = check_whatsapp_readiness(db, has_image=True)
    smap = {s.key: s.value for s in db.query(SystemSetting).all() if s.key}
    last_wh = db.query(WebhookEventLog).order_by(WebhookEventLog.id.desc()).first()
    return {
        "client_name": smap.get("client_name", "Balaji Traders"),
        "client_owner": smap.get("client_owner", "Mukesh Kanodia"),
        "vendor_name": smap.get("vendor_name", "Nexus Solutions"),
        "vendor_contact": smap.get("vendor_contact", "P. Vishruth"),
        "requested_provider": cfg["requested_provider"],
        "effective_provider": cfg["effective_provider"],
        "meta_configured": is_meta_token_configured(db) and (cfg["phone_number_id"] not in _PLACEHOLDER_PHONE_IDS),
        "meta_app_secret_configured": is_meta_app_secret_configured(db),
        "webhook_path": "/api/webhooks/whatsapp",
        "last_webhook_at": last_wh.received_at if last_wh else None,
        "last_webhook_status": last_wh.http_status if last_wh else None,
        "last_webhook_summary": last_wh.event_summary if last_wh else None,
        "text_template_name": cfg["text_template_name"],
        "image_template_name": cfg["image_template_name"],
        "template_language": cfg["template_language"],
        "text_template_approved": readiness_text["text_template_approved"],
        "image_template_approved": readiness_image["image_template_approved"],
    }


@router.get("/webhook-logs")
def get_webhook_event_logs(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    rows = db.query(WebhookEventLog).order_by(WebhookEventLog.id.desc()).limit(25).all()
    return [
        {
            "id": r.id,
            "http_status": r.http_status,
            "signature_valid": r.signature_valid,
            "messages_count": r.messages_count,
            "statuses_count": r.statuses_count,
            "event_summary": r.event_summary,
            "error_detail": r.error_detail,
            "received_at": r.received_at,
        }
        for r in rows
    ]


@router.get("")
def get_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    cfg = get_effective_whatsapp_config(db)
    settings_records = db.query(SystemSetting).all()
    res = {}
    for s in settings_records:
        # NEVER return API tokens or app secrets in GET responses
        if s.key in SECRET_SETTING_KEYS:
            continue
        res[s.key] = s.value
    # Surface effective non-secret config cleanly in settings form
    res.setdefault("whatsapp_provider", cfg["requested_provider"])
    if cfg["phone_number_id"] not in _PLACEHOLDER_PHONE_IDS:
        res["whatsapp_phone_number_id"] = cfg["phone_number_id"]
    if cfg["account_id"] not in _PLACEHOLDER_WABA_IDS:
        res["whatsapp_business_account_id"] = cfg["account_id"]
    res.setdefault("promo_text_template_name", cfg["text_template_name"])
    res.setdefault("promo_image_template_name", cfg["image_template_name"])
    res.setdefault("promo_template_language", cfg["template_language"])
    return res


@router.get("/diagnostics")
def get_runtime_diagnostics(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    cfg = get_effective_whatsapp_config(db)
    readiness_text = check_whatsapp_readiness(db, has_image=False)
    readiness_image = check_whatsapp_readiness(db, has_image=True)
    frontend_dist = (Path(__file__).resolve().parents[3] / "frontend" / "dist" / "index.html").is_file()
    return {
        "requested_provider": cfg["requested_provider"],
        "effective_provider": cfg["effective_provider"],
        "meta_token_configured": is_meta_token_configured(db),
        "meta_app_secret_configured": is_meta_app_secret_configured(db),
        "phone_number_id_configured": cfg["phone_number_id"] not in _PLACEHOLDER_PHONE_IDS,
        "waba_id_configured": cfg["account_id"] not in _PLACEHOLDER_WABA_IDS,
        "phone_number_id": "" if cfg["phone_number_id"] in _PLACEHOLDER_PHONE_IDS else cfg["phone_number_id"],
        "account_id": "" if cfg["account_id"] in _PLACEHOLDER_WABA_IDS else cfg["account_id"],
        "webhook_path": "/api/webhooks/whatsapp",
        "frontend_bundled": frontend_dist,
        "database_backend": "sqlite" if settings.DATABASE_URL.startswith("sqlite") else "postgresql",
        "text_template_approved": readiness_text["text_template_approved"],
        "image_template_approved": readiness_image["image_template_approved"],
        "blockers_text": readiness_text["blockers"],
        "blockers_image": readiness_image["blockers"],
    }


@router.post("/backup")
def create_manual_backup(
    current_user: User = Depends(require_super_admin)
):
    path = backup_sqlite_database(keep_last=14)
    if not path:
        return {"success": False, "message": "Local backup applies to file-based SQLite databases only."}
    return {"success": True, "backup_path": path, "message": "Database backup created safely."}


@router.put("")
def update_settings(
    updates: Dict[str, str] = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin)
):
    audit_details = {}
    for k, v in updates.items():
        if k not in ALLOWED_SETTING_KEYS:
            continue
        val_str = str(v or "").strip()
        if k in SECRET_SETTING_KEYS:
            # Ignore blank or masked inputs so existing secrets aren't erased
            if not val_str or set(val_str) <= {"*"}:
                continue
            audit_details[k] = "***REDACTED***"
            stored_val = val_str if val_str in _PLACEHOLDER_TOKENS or val_str == "mock_app_secret" else encrypt_secret(val_str, settings.SECRET_KEY)
        else:
            audit_details[k] = val_str
            stored_val = val_str

        s = db.query(SystemSetting).filter(SystemSetting.key == k).first()
        if s:
            s.value = stored_val
        else:
            db.add(SystemSetting(key=k, value=stored_val, description=f"Setting {k}"))

    db.add(AuditLog(
        user_id=current_user.id,
        user_name=current_user.full_name,
        action="UPDATE_SETTINGS",
        entity_type="SystemSetting",
        details=audit_details,
    ))
    db.commit()
    return {"message": "Settings updated successfully"}


@router.post("/test-meta")
async def test_meta_connection(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    """Free Meta Graph API read-only check verifying Access Token & Phone Number ID."""
    cfg = get_effective_whatsapp_config(db)
    if cfg["api_token"].strip() in _PLACEHOLDER_TOKENS:
        return {"success": False, "message": "Meta Access Token is not configured yet."}
    if cfg["phone_number_id"].strip() in _PLACEHOLDER_PHONE_IDS:
        return {"success": False, "message": "WhatsApp Phone Number ID is not configured yet."}

    url = f"https://graph.facebook.com/{cfg['api_version']}/{cfg['phone_number_id']}"
    params = {"fields": "id,verified_name,display_phone_number,quality_rating"}
    headers = {"Authorization": f"Bearer {cfg['api_token']}"}
    async with httpx.AsyncClient(timeout=15.0) as client:
        try:
            resp = await client.get(url, params=params, headers=headers)
            data = resp.json()
            if resp.status_code == 200 and data.get("id"):
                return {
                    "success": True,
                    "verified_name": data.get("verified_name"),
                    "display_phone_number": data.get("display_phone_number"),
                    "quality_rating": data.get("quality_rating"),
                    "message": (
                        f"Connected to Meta WhatsApp API: {data.get('verified_name') or 'Verified Business'} "
                        f"({data.get('display_phone_number') or cfg['phone_number_id']})"
                    ),
                }
            err_msg = data.get("error", {}).get("message", f"HTTP {resp.status_code}")
            return {"success": False, "message": f"Meta API rejected credentials: {err_msg}"}
        except Exception as e:
            return {"success": False, "message": f"Connection error contacting Meta Graph API ({type(e).__name__})"}


@router.post("/sync-meta-templates")
async def sync_meta_templates(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    """Fetch Marketing template approval statuses directly from your Meta WABA."""
    cfg = get_effective_whatsapp_config(db)
    if cfg["api_token"].strip() in _PLACEHOLDER_TOKENS:
        raise HTTPException(status_code=400, detail="Meta Access Token is required before syncing templates.")
    if cfg["account_id"].strip() in _PLACEHOLDER_WABA_IDS:
        raise HTTPException(status_code=400, detail="WhatsApp Business Account (WABA) ID is required to sync templates.")

    url = f"https://graph.facebook.com/{cfg['api_version']}/{cfg['account_id']}/message_templates"
    params = {"fields": "id,name,status,category,language,components", "limit": 100}
    headers = {"Authorization": f"Bearer {cfg['api_token']}"}

    all_remote = []
    async with httpx.AsyncClient(timeout=15.0) as client:
        next_url = url
        next_params = params
        for _ in range(5):
            try:
                resp = await client.get(next_url, params=next_params, headers=headers)
                data = resp.json()
            except Exception:
                raise HTTPException(status_code=502, detail="Failed contacting Meta Graph API to sync templates.")

            if resp.status_code != 200 or "data" not in data:
                err_msg = data.get("error", {}).get("message", f"HTTP {resp.status_code}")
                raise HTTPException(status_code=400, detail=f"Meta API error: {err_msg}")

            all_remote.extend(data.get("data", []))
            next_url = (data.get("paging") or {}).get("next")
            next_params = None
            if not next_url:
                break

    by_name = {item.get("name"): item for item in all_remote if item.get("name")}
    synced = []

    # Never keep legacy seeded mock templates active alongside live Meta templates
    for legacy_tmpl in db.query(MessageTemplate).filter(MessageTemplate.template_name.like("meta_tmpl_%")).all():
        legacy_tmpl.is_active = False

    def _extract_meta_template_parts(remote_item: dict, fallback_header: str = "NONE"):
        header_type = fallback_header
        body_text = "Hello {{1}},\n\n{{2}}\n\nRegards,\nBALAJI TRADERS"
        for comp in remote_item.get("components") or []:
            if not isinstance(comp, dict):
                continue
            ctype = str(comp.get("type") or "").upper()
            if ctype == "HEADER":
                fmt = str(comp.get("format") or "NONE").upper()
                if fmt in ("IMAGE", "TEXT", "NONE"):
                    header_type = fmt
            elif ctype == "BODY" and comp.get("text"):
                body_text = str(comp.get("text"))
        return header_type, body_text

    # Upsert all real MARKETING / UTILITY templates returned by Meta WABA
    configured_names = {cfg["text_template_name"], cfg["image_template_name"]}
    for name, remote in by_name.items():
        category = str(remote.get("category") or "MARKETING").upper()
        if category not in ("MARKETING", "UTILITY") and name not in configured_names:
            continue
        fallback_hdr = "IMAGE" if name == cfg["image_template_name"] else "NONE"
        hdr_type, body_txt = _extract_meta_template_parts(remote, fallback_header=fallback_hdr)
        local = db.query(MessageTemplate).filter(MessageTemplate.template_name == name).first()
        if local:
            local.meta_template_id = str(remote.get("id") or "")
            local.category = category
            local.approval_status = str(remote.get("status") or local.approval_status).upper()
            local.is_active = True
            if remote.get("language"):
                local.language = remote["language"]
            if remote.get("components"):
                local.header_type = hdr_type
                local.body_text = body_txt
                local.components_json = remote.get("components")
        else:
            local = MessageTemplate(
                template_name=name,
                meta_template_id=str(remote.get("id") or ""),
                category=category,
                language=remote.get("language") or cfg["template_language"],
                header_type=hdr_type,
                body_text=body_txt,
                components_json=remote.get("components"),
                approval_status=str(remote.get("status") or "PENDING").upper(),
                is_active=True,
            )
            db.add(local)
        synced.append({"name": name, "status": str(remote.get("status") or "PENDING").upper()})

    db.commit()

    return {
        "success": True,
        "remote_count": len(by_name),
        "synced_templates": synced,
        "remote_template_names": sorted(by_name.keys()),
        "message": f"Synced {len(synced)} matching template(s) from Meta WABA ({len(by_name)} total in Meta).",
    }


@router.post("/test-send")
async def send_single_test_message(
    req: SingleTestSendRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_super_admin),
):
    """
    Send one live WhatsApp test template message and save its
    Meta message ID for delivery-status tracking.
    """

    norm_phone = normalize_phone_number(req.phone_number)

    if not is_valid_phone(norm_phone):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid Indian mobile number: {req.phone_number}"
        )

    has_image = req.media_id is not None
    readiness = check_whatsapp_readiness(db, has_image=has_image)

    if not readiness["can_send"]:
        raise HTTPException(
            status_code=400,
            detail="; ".join(readiness["blockers"])
        )

    cfg = get_effective_whatsapp_config(db)

    template_name = (
        cfg["image_template_name"]
        if has_image
        else cfg["text_template_name"]
    )

    provider = MetaWhatsAppCloudProvider(
        api_token=cfg["api_token"],
        phone_number_id=cfg["phone_number_id"],
        version=cfg["api_version"],
        app_secret=cfg["app_secret"],
    ) if cfg["effective_provider"] == "meta" else None

    if provider is None:
        from app.integrations.whatsapp_provider import MockWhatsAppProvider
        provider = MockWhatsAppProvider()

    uploaded_meta_media_id = None
    if has_image:
        media_obj = db.query(CampaignMedia).filter(
            CampaignMedia.id == req.media_id
        ).first()

        if not media_obj:
            raise HTTPException(
                status_code=404,
                detail="Uploaded test image not found."
            )

        up_res = await provider.upload_media(
            media_obj.data,
            media_obj.content_type,
            media_obj.filename
        )

        if not up_res["success"]:
            raise HTTPException(
                status_code=400,
                detail=up_res.get("failure_reason") or "Image upload failed."
            )
        uploaded_meta_media_id = up_res["media_id"]

    template = db.query(MessageTemplate).filter(
        MessageTemplate.template_name == template_name
    ).first()

    if template:
        try:
            components = validate_and_build_template_components(
                template=template,
                recipient_name="Balaji Test User",
                message_text=req.message_text,
                header_media_id=uploaded_meta_media_id,
            )
        except TemplateValidationError as tv_err:
            raise HTTPException(status_code=400, detail=str(tv_err))
    else:
        components = []
        if uploaded_meta_media_id:
            components.append({
                "type": "header",
                "parameters": [{"type": "image", "image": {"id": uploaded_meta_media_id}}],
            })
        components.append({
            "type": "body",
            "parameters": [
                {"type": "text", "text": "Balaji Test User"},
                {"type": "text", "text": sanitize_template_param(req.message_text)},
            ],
        })

    send_res = await provider.send_template_message(
        recipient_phone=norm_phone,
        template_name=template_name,
        language_code=cfg["template_language"],
        components=components,
    )

    if not send_res["success"]:
        raise HTTPException(
            status_code=400,
            detail=send_res.get("failure_reason") or "Test message failed."
        )

    # Save the accepted message, even when the recipient
    # is not present in the CRM customer database.
    test_message = WhatsAppMessage(
        customer_id=None,
        customer_name_snapshot="Test Recipient",
        phone_number=norm_phone,
        message_type="TEST",
        template_id=template.id if template else None,
        content_preview=f"Test message using template: {template_name}",
        whatsapp_message_id=send_res.get("message_id"),
        status=send_res.get("status") or "SUBMITTED",
        sent_at=datetime.datetime.utcnow() if send_res.get("success") else None,
        api_response_raw=send_res.get("raw_response") or {},
    )

    try:
        db.add(test_message)
        db.commit()
        db.refresh(test_message)

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail=(
                "Meta accepted the message, but the application "
                "could not save its tracking record. Check backend logs."
            )
        )

    return {
        "success": True,
        "provider": cfg["effective_provider"],
        "phone_number": norm_phone,
        "template_name": template_name,
        "message_id": send_res["message_id"],
        "status": test_message.status,
        "database_message_id": test_message.id,
        "message": "Meta accepted the test message and its tracking record was saved.",
    }