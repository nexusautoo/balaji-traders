from typing import Dict, Optional
from sqlalchemy.orm import Session
from app.config import settings
from app.models.models import SystemSetting, MessageTemplate
from app.security.crypto import decrypt_secret

_PLACEHOLDER_PHONE_IDS = {"", "109876543210123", "mock_phone_number_id", "your_meta_phone_number_id_here"}
_PLACEHOLDER_WABA_IDS = {"", "987654321098765", "mock_waba_id", "your_whatsapp_business_account_id_here"}
_PLACEHOLDER_TOKENS = {"", "mock_token", "your_meta_system_user_access_token_here"}
_PLACEHOLDER_APP_SECRETS = {"", "mock_app_secret", "your_meta_app_secret_here"}
SECRET_SETTING_KEYS = {"whatsapp_api_token", "whatsapp_app_secret"}


def get_setting_map(db: Optional[Session]) -> Dict[str, str]:
    if db is None:
        return {}
    rows = db.query(SystemSetting).all()
    return {row.key: row.value for row in rows if row.key}


def _pick_non_placeholder(primary: str, fallback: str, placeholders: set) -> str:
    p = (primary or "").strip()
    if p and p not in placeholders:
        return p
    f = (fallback or "").strip()
    if f and f not in placeholders:
        return f
    return p or f


def get_effective_api_token(db: Optional[Session] = None, setting_map: Optional[Dict[str, str]] = None) -> str:
    smap = setting_map if setting_map is not None else get_setting_map(db)
    stored = decrypt_secret(smap.get("whatsapp_api_token", ""), settings.SECRET_KEY)
    return _pick_non_placeholder(
        stored,
        settings.WHATSAPP_API_TOKEN or "",
        _PLACEHOLDER_TOKENS,
    )


def get_effective_app_secret(db: Optional[Session] = None, setting_map: Optional[Dict[str, str]] = None) -> str:
    smap = setting_map if setting_map is not None else get_setting_map(db)
    stored = decrypt_secret(smap.get("whatsapp_app_secret", ""), settings.SECRET_KEY)
    return _pick_non_placeholder(
        stored,
        settings.WHATSAPP_APP_SECRET or "",
        _PLACEHOLDER_APP_SECRETS,
    )


def is_meta_token_configured(db: Optional[Session] = None) -> bool:
    return get_effective_api_token(db).strip() not in _PLACEHOLDER_TOKENS


def is_meta_app_secret_configured(db: Optional[Session] = None) -> bool:
    return get_effective_app_secret(db).strip() not in _PLACEHOLDER_APP_SECRETS


def get_effective_whatsapp_config(db: Optional[Session] = None) -> Dict[str, str]:
    setting_map = get_setting_map(db)

    requested_provider = (
        setting_map.get("whatsapp_provider") or settings.WHATSAPP_PROVIDER or "mock"
    ).strip().lower()

    phone_number_id = _pick_non_placeholder(
        setting_map.get("whatsapp_phone_number_id", ""),
        settings.WHATSAPP_PHONE_NUMBER_ID or "",
        _PLACEHOLDER_PHONE_IDS,
    )
    account_id = _pick_non_placeholder(
        setting_map.get("whatsapp_business_account_id", ""),
        settings.WHATSAPP_ACCOUNT_ID or "",
        _PLACEHOLDER_WABA_IDS,
    )
    api_token = get_effective_api_token(db, setting_map=setting_map)
    app_secret = get_effective_app_secret(db, setting_map=setting_map)

    token_ready = api_token.strip() not in _PLACEHOLDER_TOKENS
    phone_ready = phone_number_id.strip() not in _PLACEHOLDER_PHONE_IDS

    if requested_provider == "worker":
        effective_provider = "worker"
    elif requested_provider == "meta" and token_ready and phone_ready:
        effective_provider = "meta"
    else:
        effective_provider = "mock"

    return {
        "requested_provider": requested_provider,
        "effective_provider": effective_provider,
        "phone_number_id": phone_number_id,
        "account_id": account_id,
        "api_version": settings.WHATSAPP_API_VERSION,
        "api_token": api_token,
        "app_secret": app_secret,
        "text_template_name": (setting_map.get("promo_text_template_name") or "balaji_promo_text").strip(),
        "image_template_name": (setting_map.get("promo_image_template_name") or "balaji_promo_image").strip(),
        "template_language": (setting_map.get("promo_template_language") or "en").strip(),
    }


def check_whatsapp_readiness(
    db: Session,
    has_image: bool = False,
    template_name: Optional[str] = None,
) -> Dict[str, object]:
    """
    Check whether the configured WhatsApp Cloud API & Marketing template setup
    supports sending promotional text / image campaigns safely.
    Never blocks Test Mode, but clearly surfaces missing Meta requirements.
    """
    cfg = get_effective_whatsapp_config(db)
    token_ready = cfg["api_token"].strip() not in _PLACEHOLDER_TOKENS
    phone_ready = cfg["phone_number_id"].strip() not in _PLACEHOLDER_PHONE_IDS
    waba_ready = cfg["account_id"].strip() not in _PLACEHOLDER_WABA_IDS
    app_secret_ready = cfg["app_secret"].strip() not in _PLACEHOLDER_APP_SECRETS
    if cfg["requested_provider"] == "worker":
        return {
            "requested_provider": "worker",
            "effective_provider": "worker",
            "meta_token_configured": token_ready,
            "phone_number_id_configured": phone_ready,
            "waba_id_configured": waba_ready,
            "text_template_name": cfg["text_template_name"],
            "text_template_approved": True,
            "image_template_name": cfg["image_template_name"],
            "image_template_approved": True,
            "template_language": cfg["template_language"],
            "can_send": True,
            "blockers": [],
            "warnings": [
                "External Playwright Worker Mode active. Keep wa_local_worker.py running on your Windows PC to send queued campaigns and update statuses."
            ],
        }


    text_tmpl = db.query(MessageTemplate).filter(
        MessageTemplate.template_name == cfg["text_template_name"]
    ).first()
    image_tmpl = db.query(MessageTemplate).filter(
        MessageTemplate.template_name == cfg["image_template_name"]
    ).first()

    text_approved = bool(text_tmpl and text_tmpl.approval_status == "APPROVED" and text_tmpl.is_active)
    image_approved = bool(image_tmpl and image_tmpl.approval_status == "APPROVED" and image_tmpl.is_active and image_tmpl.header_type == "IMAGE")

    explicit_tmpl = None
    if template_name:
        explicit_tmpl = db.query(MessageTemplate).filter(
            MessageTemplate.template_name == template_name.strip()
        ).first()

    blockers = []
    warnings = []

    if cfg["requested_provider"] == "meta":
        if not token_ready:
            blockers.append("Meta Access Token (WHATSAPP_API_TOKEN) is missing. Add it in WhatsApp & Admin settings or Render environment variables.")
        if not phone_ready:
            blockers.append("WhatsApp Phone Number ID is missing. Add your live Meta Phone Number ID in WhatsApp & Admin settings or Render env.")
        if template_name:
            if not explicit_tmpl or not explicit_tmpl.is_active or explicit_tmpl.approval_status != "APPROVED":
                blockers.append(
                    f"Template '{template_name}' is not APPROVED yet. "
                    "Approve it in Meta WhatsApp Manager, then click 'Sync Meta Templates' in Settings."
                )
        else:
            if not has_image and not text_approved:
                blockers.append(
                    f"Marketing text template '{cfg['text_template_name']}' is not APPROVED yet. "
                    "Create & approve it in Meta WhatsApp Manager, then click 'Sync Templates from Meta' in WhatsApp & Admin."
                )
            if has_image and not image_approved:
                blockers.append(
                    f"Marketing image-header template '{cfg['image_template_name']}' is not APPROVED with an IMAGE header yet. "
                    "Create & approve it in Meta WhatsApp Manager, then click 'Sync Templates from Meta' in WhatsApp & Admin."
                )
    else:
        if token_ready and phone_ready:
            warnings.append(
                "Meta WhatsApp credentials are detected, but Messaging Mode is currently set to Pre-Launch Test Mode. Switch to 'LIVE WHATSAPP CLOUD API' in WhatsApp & Admin when ready to send real messages."
            )
        else:
            warnings.append(
                "Pre-Launch Test Mode active (real WhatsApp API not connected yet). Add Balaji Traders' Meta Access Token, Phone Number ID & WABA ID in WhatsApp & Admin or Render env, then switch to Live Mode."
            )
        if not text_approved or not image_approved:
            warnings.append(
                f"Meta Marketing templates '{cfg['text_template_name']}' (text) and '{cfg['image_template_name']}' (single image+text message) must be APPROVED in Meta WhatsApp Manager before live sending."
            )

    can_send_live = (cfg["effective_provider"] == "meta") and (len(blockers) == 0)
    can_send = True if cfg["requested_provider"] == "mock" else can_send_live

    return {
        "requested_provider": cfg["requested_provider"],
        "effective_provider": cfg["effective_provider"],
        "meta_token_configured": token_ready,
        "meta_app_secret_configured": app_secret_ready,
        "phone_number_id_configured": phone_ready,
        "waba_id_configured": waba_ready,
        "text_template_name": cfg["text_template_name"],
        "text_template_approved": text_approved,
        "image_template_name": cfg["image_template_name"],
        "image_template_approved": image_approved,
        "template_language": cfg["template_language"],
        "can_send": can_send,
        "blockers": blockers,
        "warnings": warnings,
    }
