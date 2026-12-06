import re
import uuid
import hmac
import hashlib
import asyncio
from abc import ABC, abstractmethod
from typing import Dict, Any, Optional, List
import httpx

from app.config import settings
from app.runtime_config import get_effective_whatsapp_config


def sanitize_template_param(value: Any) -> str:
    """
    Meta WhatsApp Cloud API rejects template params containing newlines, tabs,
    or more than 4 consecutive spaces (#132018). Collapse whitespace safely.
    """
    return " ".join(str(value or "").split())


def extract_first_phone(raw_value: Any) -> str:
    """
    Extract ONLY the first phone number when a field contains multiple numbers
    (e.g., separated by ',', '/', ';', '|', '&', newline, or spaces) and clean
    Excel float artifacts like '9100527801.0'.
    """
    if raw_value is None:
        return ""
    if isinstance(raw_value, float):
        if raw_value != raw_value:  # NaN
            return ""
        if raw_value.is_integer():
            return str(int(raw_value))
        return f"{raw_value:.0f}"
    if isinstance(raw_value, int):
        return str(raw_value)

    text = str(raw_value).strip()
    if not text or text.lower() in {"nan", "none", "null"}:
        return ""

    # Strip Excel float '.0' suffix when the cell string is e.g. '9100527801.0'
    text = re.sub(r"\.0+\b", "", text)

    # Split on common multi-number delimiters first and take the first non-empty part
    parts = [p.strip() for p in re.split(r"[,/;|&;\n\r]+", text) if p.strip()]
    first_part = parts[0] if parts else text

    # Handle two space-separated phone numbers in one cell like "9876543210 9123456789"
    space_tokens = [tok for tok in first_part.split() if re.search(r"\d{7,}", tok)]
    if len(space_tokens) > 1:
        first_part = space_tokens[0]

    return first_part


def normalize_phone_number(phone: Any) -> str:
    """
    Normalizes Indian phone numbers to E.164 digits without '+' using only the FIRST number.
    '+91 98765-43210'             -> '919876543210'
    '09876543210'                 -> '919876543210'
    '0091 9876543210'             -> '919876543210'
    '9876543210'                  -> '919876543210'
    '9848071959, 9347883255'      -> '919848071959'
    '9100527801.0'                -> '919100527801'
    """
    first_raw = extract_first_phone(phone)
    cleaned = re.sub(r"[^\d]", "", first_raw).lstrip("0")
    if cleaned.startswith("910") and len(cleaned) == 13:
        cleaned = "91" + cleaned[3:]
    elif len(cleaned) == 10:
        cleaned = "91" + cleaned
    elif cleaned.startswith("91") and len(cleaned) == 12:
        pass
    return cleaned


def is_valid_phone(phone: Any) -> bool:
    norm = normalize_phone_number(phone)
    return bool(re.match(r"^91[6789]\d{9}$", norm))


class BaseWhatsAppProvider(ABC):
    @abstractmethod
    async def upload_media(
        self,
        file_bytes: bytes,
        content_type: str,
        filename: str,
    ) -> Dict[str, Any]:
        pass

    @abstractmethod
    async def send_template_message(
        self,
        recipient_phone: str,
        template_name: str,
        language_code: str,
        components: List[Dict[str, Any]],
        client: Optional[httpx.AsyncClient] = None
    ) -> Dict[str, Any]:
        pass

    @abstractmethod
    def verify_webhook_signature(self, payload: bytes, signature_header: str) -> bool:
        pass


class MockWhatsAppProvider(BaseWhatsAppProvider):
    def __init__(self):
        self.provider_name = "MOCK_PROVIDER"

    async def upload_media(
        self,
        file_bytes: bytes,
        content_type: str,
        filename: str,
    ) -> Dict[str, Any]:
        mock_media_id = f"mock_media_{uuid.uuid4().hex[:16]}"
        return {
            "success": True,
            "media_id": mock_media_id,
            "failure_reason": None,
            "raw_response": {"id": mock_media_id, "mode": "MOCK_SIMULATION"},
        }

    async def send_template_message(
        self,
        recipient_phone: str,
        template_name: str,
        language_code: str,
        components: List[Dict[str, Any]],
        client: Optional[httpx.AsyncClient] = None
    ) -> Dict[str, Any]:
        norm_phone = normalize_phone_number(recipient_phone)
        if not is_valid_phone(norm_phone):
            return {
                "success": False,
                "message_id": None,
                "status": "FAILED",
                "failure_reason": f"Invalid Indian mobile number: {recipient_phone}",
                "raw_response": {"error": "Invalid phone format"}
            }

        # Honest status: API accepted request -> SUBMITTED (awaiting delivery webhook)
        mock_msg_id = f"wamid.HBgM{norm_phone}MOCK{uuid.uuid4().hex[:16]}"
        return {
            "success": True,
            "message_id": mock_msg_id,
            "status": "SUBMITTED",
            "failure_reason": None,
            "raw_response": {
                "messaging_product": "whatsapp",
                "contacts": [{"input": recipient_phone, "wa_id": norm_phone}],
                "messages": [{"id": mock_msg_id, "message_status": "accepted"}],
                "mode": "MOCK_SIMULATION"
            }
        }

    def verify_webhook_signature(self, payload: bytes, signature_header: str) -> bool:
        return True


class MetaWhatsAppCloudProvider(BaseWhatsAppProvider):
    def __init__(
        self,
        api_token: Optional[str] = None,
        phone_number_id: Optional[str] = None,
        version: Optional[str] = None,
        app_secret: Optional[str] = None,
    ):
        self.api_token = api_token or settings.WHATSAPP_API_TOKEN
        self.phone_number_id = phone_number_id or settings.WHATSAPP_PHONE_NUMBER_ID
        self.version = version or settings.WHATSAPP_API_VERSION
        self.app_secret = app_secret or settings.WHATSAPP_APP_SECRET
        self.base_url = f"https://graph.facebook.com/{self.version}/{self.phone_number_id}/messages"
        self.media_url = f"https://graph.facebook.com/{self.version}/{self.phone_number_id}/media"

    async def upload_media(
        self,
        file_bytes: bytes,
        content_type: str,
        filename: str,
    ) -> Dict[str, Any]:
        headers = {"Authorization": f"Bearer {self.api_token}"}
        data = {"messaging_product": "whatsapp"}
        files = {"file": (filename, file_bytes, content_type)}

        async with httpx.AsyncClient(timeout=30.0) as client:
            try:
                resp = await client.post(self.media_url, headers=headers, data=data, files=files)
                resp_json = resp.json()
                if resp.status_code in (200, 201) and resp_json.get("id"):
                    return {
                        "success": True,
                        "media_id": resp_json["id"],
                        "failure_reason": None,
                        "raw_response": resp_json,
                    }
                error_msg = resp_json.get("error", {}).get("message", f"HTTP {resp.status_code}")
                return {
                    "success": False,
                    "media_id": None,
                    "failure_reason": f"Media upload failed: {error_msg}",
                    "raw_response": resp_json,
                }
            except Exception as e:
                return {
                    "success": False,
                    "media_id": None,
                    "failure_reason": f"Media upload error ({type(e).__name__})",
                    "raw_response": {"exception_type": type(e).__name__},
                }

    async def send_template_message(
        self,
        recipient_phone: str,
        template_name: str,
        language_code: str,
        components: List[Dict[str, Any]],
        client: Optional[httpx.AsyncClient] = None
    ) -> Dict[str, Any]:
        norm_phone = normalize_phone_number(recipient_phone)
        if not is_valid_phone(norm_phone):
            return {
                "success": False,
                "message_id": None,
                "status": "FAILED",
                "failure_reason": f"Invalid mobile format: {recipient_phone}",
                "raw_response": {"error": "Invalid format"}
            }

        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": norm_phone,
            "type": "template",
            "template": {
                "name": template_name,
                "language": {"code": language_code},
                "components": components
            }
        }

        headers = {
            "Authorization": f"Bearer {self.api_token}",
            "Content-Type": "application/json"
        }

        async def _post_with_retry(http_client: httpx.AsyncClient) -> Dict[str, Any]:
            max_attempts = 3
            for attempt in range(max_attempts):
                try:
                    resp = await http_client.post(self.base_url, json=payload, headers=headers)
                    data = resp.json()
                    if resp.status_code == 200 and "messages" in data and len(data["messages"]) > 0:
                        msg_id = data["messages"][0]["id"]
                        return {
                            "success": True,
                            "message_id": msg_id,
                            "status": "SUBMITTED",
                            "failure_reason": None,
                            "raw_response": data
                        }
                    if resp.status_code in (429, 500, 502, 503, 504) and attempt < max_attempts - 1:
                        backoff = float(2 ** attempt)  # Exponential backoff: 1s, 2s (max 2 retries)
                        retry_after_raw = resp.headers.get("Retry-After") if hasattr(resp, "headers") else None
                        if retry_after_raw and str(retry_after_raw).isdigit():
                            backoff = min(10.0, max(backoff, float(retry_after_raw)))
                        await asyncio.sleep(backoff)
                        continue
                    error_obj = data.get("error", {}) if isinstance(data, dict) else {}
                    error_msg = error_obj.get("message", f"HTTP {resp.status_code}")
                    error_code = str(error_obj.get("code", resp.status_code))
                    return {
                        "success": False,
                        "message_id": None,
                        "status": "FAILED",
                        "error_code": error_code,
                        "failure_reason": error_msg,
                        "raw_response": data
                    }
                except httpx.ConnectTimeout as e:
                    # TCP connection timed out BEFORE request bytes were sent -> safe to retry with exponential backoff
                    if attempt < max_attempts - 1:
                        await asyncio.sleep(float(2 ** attempt))
                        continue
                    return {
                        "success": False,
                        "message_id": None,
                        "status": "FAILED",
                        "error_code": "CONNECT_TIMEOUT",
                        "failure_reason": f"Connection timed out before sending request ({type(e).__name__})",
                        "raw_response": {"exception_type": type(e).__name__}
                    }
                except httpx.TimeoutException as e:
                    # NEVER auto-retry on HTTP read/write timeout after sending bytes:
                    # Meta may have already queued the message; record unconfirmed failure safely.
                    return {
                        "success": False,
                        "message_id": None,
                        "status": "FAILED",
                        "error_code": "TIMEOUT_UNCONFIRMED",
                        "failure_reason": "Request timed out before Meta confirmation (auto-retry disabled to avoid double billing).",
                        "raw_response": {"exception_type": type(e).__name__, "timeout_unconfirmed": True}
                    }
                except httpx.ConnectError as e:
                    if attempt < max_attempts - 1:
                        await asyncio.sleep(float(2 ** attempt))
                        continue
                    return {
                        "success": False,
                        "message_id": None,
                        "status": "FAILED",
                        "error_code": "CONNECT_ERROR",
                        "failure_reason": f"Network connect error ({type(e).__name__})",
                        "raw_response": {"exception_type": type(e).__name__}
                    }
                except Exception as e:
                    return {
                        "success": False,
                        "message_id": None,
                        "status": "FAILED",
                        "error_code": "PROVIDER_ERROR",
                        "failure_reason": f"Provider dispatch error ({type(e).__name__})",
                        "raw_response": {"exception_type": type(e).__name__}
                    }
            return {
                "success": False,
                "message_id": None,
                "status": "FAILED",
                "failure_reason": "Exhausted retry attempts",
                "raw_response": {}
            }

        if client is not None:
            return await _post_with_retry(client)

        async with httpx.AsyncClient(timeout=15.0) as owned_client:
            return await _post_with_retry(owned_client)

    def verify_webhook_signature(self, payload: bytes, signature_header: str) -> bool:
        if not signature_header or not signature_header.startswith("sha256="):
            return False
        expected_sig = signature_header[7:]
        computed_sig = hmac.new(
            self.app_secret.encode("utf-8"),
            msg=payload,
            digestmod=hashlib.sha256
        ).hexdigest()
        return hmac.compare_digest(expected_sig, computed_sig)


async def dispatch_provider_batch(
    provider: BaseWhatsAppProvider,
    items: List[Dict[str, Any]],
    concurrency: int = 15
) -> List[Dict[str, Any]]:
    """
    Dispatch a batch of template payloads in parallel chunks with bounded concurrency
    and Promise.allSettled-equivalent exception isolation (return_exceptions=True).
    Each item requires: phone, template_name, language_code, components.
    """
    if not items:
        return []

    sem = asyncio.Semaphore(concurrency)
    is_meta = isinstance(provider, MetaWhatsAppCloudProvider)

    async def _send_with_sem(item: Dict[str, Any], client: Optional[httpx.AsyncClient]) -> Dict[str, Any]:
        async with sem:
            return await provider.send_template_message(
                recipient_phone=item["phone"],
                template_name=item["template_name"],
                language_code=item["language_code"],
                components=item["components"],
                client=client
            )

    if is_meta:
        async with httpx.AsyncClient(timeout=15.0, limits=httpx.Limits(max_connections=concurrency + 5)) as client:
            raw_results = await asyncio.gather(
                *[_send_with_sem(item, client) for item in items],
                return_exceptions=True,
            )
    else:
        raw_results = await asyncio.gather(
            *[_send_with_sem(item, None) for item in items],
            return_exceptions=True,
        )

    normalized: List[Dict[str, Any]] = []
    for res in raw_results:
        if isinstance(res, Exception):
            normalized.append({
                "success": False,
                "message_id": None,
                "status": "FAILED",
                "error_code": "PROVIDER_ERROR",
                "failure_reason": f"Provider dispatch error ({type(res).__name__})",
                "raw_response": {"exception_type": type(res).__name__},
            })
        else:
            normalized.append(res)
    return normalized


def get_whatsapp_provider(db=None) -> BaseWhatsAppProvider:
    cfg = get_effective_whatsapp_config(db)
    if cfg["effective_provider"] == "meta":
        return MetaWhatsAppCloudProvider(
            api_token=cfg["api_token"],
            phone_number_id=cfg["phone_number_id"],
            version=cfg["api_version"],
            app_secret=cfg["app_secret"],
        )
    return MockWhatsAppProvider()
