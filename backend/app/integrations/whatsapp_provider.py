import re
import uuid
import hmac
import hashlib
import asyncio
import httpx
from abc import ABC, abstractmethod
from typing import Dict, Any, Optional, List
from app.config import settings
from app.runtime_config import get_effective_whatsapp_config

def sanitize_template_param(value: Any) -> str:
    """
    Meta WhatsApp Cloud API rejects template params containing newlines, tabs,
    or more than 4 consecutive spaces (#132018). Collapse whitespace safely.
    """
    return " ".join(str(value or "").split())

def normalize_phone_number(phone: str) -> str:
    """
    Normalizes Indian phone numbers to E.164 digits without '+'
    '+91 98765-43210' -> '919876543210'
    '09876543210'     -> '919876543210'
    '9876543210'      -> '919876543210'
    """
    cleaned = re.sub(r"[^\d]", "", str(phone or ""))
    if cleaned.startswith("0") and len(cleaned) == 11:
        cleaned = "91" + cleaned[1:]
    elif len(cleaned) == 10:
        cleaned = "91" + cleaned
    elif cleaned.startswith("91") and len(cleaned) == 12:
        pass
    return cleaned

def is_valid_phone(phone: str) -> bool:
    norm = normalize_phone_number(phone)
    return bool(re.match(r"^91[6789]\d{9}$", norm))


class BaseWhatsAppProvider(ABC):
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

        mock_msg_id = f"wamid.HBgM{norm_phone}FAIl{uuid.uuid4().hex[:16]}"
        return {
            "success": True,
            "message_id": mock_msg_id,
            "status": "SENT",
            "failure_reason": None,
            "raw_response": {
                "messaging_product": "whatsapp",
                "contacts": [{"input": recipient_phone, "wa_id": norm_phone}],
                "messages": [{"id": mock_msg_id}],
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

        async def _post(http_client: httpx.AsyncClient) -> Dict[str, Any]:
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
                error_msg = data.get("error", {}).get("message", f"HTTP {resp.status_code}")
                return {
                    "success": False,
                    "message_id": None,
                    "status": "FAILED",
                    "failure_reason": error_msg,
                    "raw_response": data
                }
            except Exception as e:
                return {
                    "success": False,
                    "message_id": None,
                    "status": "FAILED",
                    "failure_reason": str(e),
                    "raw_response": {"exception": str(e)}
                }

        if client is not None:
            return await _post(client)

        async with httpx.AsyncClient(timeout=15.0) as owned_client:
            return await _post(owned_client)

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
    concurrency: int = 10
) -> List[Dict[str, Any]]:
    """
    Dispatch a batch of template payloads with bounded concurrency and HTTP connection reuse.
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
            return await asyncio.gather(*[_send_with_sem(item, client) for item in items])
    return await asyncio.gather(*[_send_with_sem(item, None) for item in items])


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
