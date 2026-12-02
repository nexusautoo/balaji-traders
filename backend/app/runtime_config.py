from typing import Dict, Optional
from sqlalchemy.orm import Session
from app.config import settings
from app.models.models import SystemSetting, MessageTemplate

_PLACEHOLDER_PHONE_ID = "109876543210123"
_PLACEHOLDER_WABA_ID = "987654321098765"
_PLACEHOLDER_TOKENS = {"", "mock_token", "your_meta_system_user_access_token_here"}
_PLACEHOLDER_APP_SECRETS = {"", "mock_app_secret", "your_meta_app_secret_here"}


def get_setting_map(db: Optional[Session]) -> Dict[str, str]:
    if db is None:
        return {}
    rows = db.query(SystemSetting).all()
    return {row.key: row.value for row in rows if row.key}


def is_meta_token_configured() -> bool:
    return settings.WHATSAPP_API_TOKEN.strip() not in _PLACEHOLDER_TOKENS


def is_meta_app_secret_configured() -> bool:
    return settings.WHATSAPP_APP_SECRET.strip() not in _PLACEHOLDER_APP_SECRETS


def get_effective_whatsapp_config(db: Optional[Session] = None) -> Dict[str, str]:
    setting_map = get_setting_map(db)

    requested_provider = (
        setting_map.get("whatsapp_provider") or settings.WHATSAPP_PROVIDER or "mock"
    ).strip().lower()

    db_phone_id = (setting_map.get("whatsapp_phone_number_id") or "").strip()
    env_phone_id = (settings.WHATSAPP_PHONE_NUMBER_ID or "").strip()
    if db_phone_id and db_phone_id != _PLACEHOLDER_PHONE_ID:
        phone_number_id = db_phone_id
    elif env_phone_id and env_phone_id != "mock_phone_number_id":
        phone_number_id = env_phone_id
    else:
        phone_number_id = db_phone_id or env_phone_id

    db_waba_id = (setting_map.get("whatsapp_business_account_id") or "").strip()
    env_waba_id = (settings.WHATSAPP_ACCOUNT_ID or "").strip()
    if db_waba_id and db_waba_id != _PLACEHOLDER_WABA_ID:
        account_id = db_waba_id
    elif env_waba_id and env_waba_id != "mock_waba_id":
        account_id = env_waba_id
    else:
        account_id = db_waba_id or env_waba_id

    token_ready = is_meta_token_configured()
    phone_ready = bool(phone_number_id and phone_number_id not in {_PLACEHOLDER_PHONE_ID, "mock_phone_number_id"})
    effective_provider = "meta" if (requested_provider == "meta" and token_ready and phone_ready) else "mock"

    return {
        "requested_provider": requested_provider,
        "effective_provider": effective_provider,
        "phone_number_id": phone_number_id,
        "account_id": account_id,
        "api_version": settings.WHATSAPP_API_VERSION,
        "api_token": settings.WHATSAPP_API_TOKEN,
        "app_secret": settings.WHATSAPP_APP_SECRET,
        "text_template_name": (setting_map.get("promo_text_template_name") or "balaji_promo_text").strip(),
        "image_template_name": (setting_map.get("promo_image_template_name") or "balaji_promo_image").strip(),
        "template_language": (setting_map.get("promo_template_language") or "en").strip(),
    }


def check_whatsapp_readiness(db: Session, has_image: bool = False) -> Dict[str, object]:
    """
    Check whether the configured WhatsApp Cloud API & Marketing template setup
    supports sending promotional text / image campaigns safely.
    Never blocks Mock Simulation mode, but clearly surfaces missing Meta requirements.
    """
    cfg = get_effective_whatsapp_config(db)
    token_ready = is_meta_token_configured()
    phone_ready = bool(cfg["phone_number_id"] and cfg["phone_number_id"] not in {_PLACEHOLDER_PHONE_ID, "mock_phone_number_id"})

    text_tmpl = db.query(MessageTemplate).filter(
        MessageTemplate.template_name == cfg["text_template_name"]
    ).first()
    image_tmpl = db.query(MessageTemplate).filter(
        MessageTemplate.template_name == cfg["image_template_name"]
    ).first()

    text_approved = bool(text_tmpl and text_tmpl.approval_status == "APPROVED" and text_tmpl.is_active)
    image_approved = bool(image_tmpl and image_tmpl.approval_status == "APPROVED" and image_tmpl.is_active and image_tmpl.header_type == "IMAGE")

    blockers = []
    warnings = []

    if cfg["requested_provider"] == "meta":
        if not token_ready:
            blockers.append("WHATSAPP_API_TOKEN is missing or still set to a placeholder in backend environment variables.")
        if not phone_ready:
            blockers.append("WhatsApp Phone Number ID is not configured with a live Meta Phone Number ID.")
        if not has_image and not text_approved:
            blockers.append(
                f"Marketing text template '{cfg['text_template_name']}' is not marked APPROVED in Meta WhatsApp Manager. "
                "Promotional broadcasts outside the 24-hour customer window require a Meta-approved Marketing template."
            )
        if has_image and not image_approved:
            blockers.append(
                f"Marketing image-header template '{cfg['image_template_name']}' is not marked APPROVED with an IMAGE header. "
                "Create & approve a Marketing template in Meta WhatsApp Manager with an Image Header and Body variables {{1}} (customer name) and {{2}} (message)."
            )
    else:
        warnings.append(
            "Running in MOCK SIMULATION mode: campaigns can be tested end-to-end safely without sending real WhatsApp messages."
        )
        if not text_approved or not image_approved:
            warnings.append(
                "Before switching to live Meta Cloud API, ensure Marketing templates "
                f"'{cfg['text_template_name']}' (text) and '{cfg['image_template_name']}' (image header) "
                "are created and APPROVED in your Meta WhatsApp Business Manager."
            )

    can_send_live = (cfg["effective_provider"] == "meta") and (len(blockers) == 0)
    can_send = True if cfg["effective_provider"] == "mock" else can_send_live

    return {
        "requested_provider": cfg["requested_provider"],
        "effective_provider": cfg["effective_provider"],
        "meta_token_configured": token_ready,
        "phone_number_id_configured": phone_ready,
        "text_template_name": cfg["text_template_name"],
        "text_template_approved": text_approved,
        "image_template_name": cfg["image_template_name"],
        "image_template_approved": image_approved,
        "template_language": cfg["template_language"],
        "can_send": can_send,
        "blockers": blockers,
        "warnings": warnings,
    }
