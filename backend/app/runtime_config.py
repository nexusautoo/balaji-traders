from typing import Dict, Optional, Tuple
from sqlalchemy.orm import Session
from app.config import settings
from app.models.models import SystemSetting

_PLACEHOLDER_PHONE_ID = "109876543210123"
_PLACEHOLDER_WABA_ID = "987654321098765"
_PLACEHOLDER_TOKENS = {"", "mock_token", "your_meta_system_user_access_token_here"}
_PLACEHOLDER_APP_SECRETS = {"", "mock_app_secret", "your_meta_app_secret_here"}


def get_setting_map(db: Optional[Session]) -> Dict[str, str]:
    if db is None:
        return {}
    rows = db.query(SystemSetting).all()
    return {row.key: row.value for row in rows if row.key}


def parse_hhmm(value: Optional[str], default_hour: int, default_minute: int) -> Tuple[int, int]:
    if not value or ":" not in value:
        return default_hour, default_minute
    try:
        hour_str, minute_str = value.strip().split(":", 1)
        hour = int(hour_str)
        minute = int(minute_str)
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            return hour, minute
    except ValueError:
        pass
    return default_hour, default_minute


def get_monday_schedule_time(db: Optional[Session] = None) -> Tuple[int, int]:
    setting_map = get_setting_map(db)
    return parse_hhmm(
        setting_map.get("monday_execution_time"),
        settings.MONDAY_EXECUTION_HOUR,
        settings.MONDAY_EXECUTION_MINUTE,
    )


def get_staleness_threshold_days(db: Optional[Session] = None) -> int:
    setting_map = get_setting_map(db)
    raw = setting_map.get("staleness_threshold_days")
    if raw is not None:
        try:
            days = int(raw)
            if days >= 0:
                return days
        except ValueError:
            pass
    return settings.DATA_STALENESS_THRESHOLD_DAYS


def is_monday_catchup_enabled(db: Optional[Session] = None) -> bool:
    setting_map = get_setting_map(db)
    raw = setting_map.get("monday_catchup_enabled", "true").strip().lower()
    return raw not in {"false", "0", "no", "off"}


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
    effective_provider = "meta" if (requested_provider == "meta" and token_ready) else "mock"

    return {
        "requested_provider": requested_provider,
        "effective_provider": effective_provider,
        "phone_number_id": phone_number_id,
        "account_id": account_id,
        "api_version": settings.WHATSAPP_API_VERSION,
        "api_token": settings.WHATSAPP_API_TOKEN,
        "app_secret": settings.WHATSAPP_APP_SECRET,
    }
