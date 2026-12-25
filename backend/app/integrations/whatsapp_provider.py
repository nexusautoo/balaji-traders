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


class TemplateValidationError(ValueError):
    """Raised when template components or parameters fail Meta 132000 pre-flight checks."""
    pass


def extract_template_placeholders(text: Optional[str]) -> List[int]:
    """Return sorted unique positional placeholder indices like [1, 2] from '{{1}} ... {{2}}'."""
    if not text:
        return []
    found = {int(m) for m in re.findall(r"\{\{(\d+)\}\}", str(text)) if m.isdigit() and int(m) > 0}
    return sorted(found)


def get_template_requirements(template: Any) -> Dict[str, Any]:
    """
    Inspect a MessageTemplate (or dict) to determine exact header type and body parameter count
    from Meta components_json when available, or body_text / header_type fallback.
    """
    if isinstance(template, dict):
        header_type = str(template.get("header_type") or "NONE").upper()
        header_text = template.get("header_text")
        body_text = template.get("body_text") or ""
        components_json = template.get("components_json")
        name = template.get("template_name") or "template"
    else:
        header_type = str(getattr(template, "header_type", None) or "NONE").upper()
        header_text = getattr(template, "header_text", None)
        body_text = getattr(template, "body_text", None) or ""
        components_json = getattr(template, "components_json", None)
        name = getattr(template, "template_name", None) or "template"

    if isinstance(components_json, list):
        for comp in components_json:
            if not isinstance(comp, dict):
                continue
            ctype = str(comp.get("type") or "").upper()
            if ctype == "HEADER":
                fmt = str(comp.get("format") or "NONE").upper()
                if fmt in ("NONE", "TEXT", "IMAGE", "DOCUMENT", "VIDEO"):
                    header_type = fmt
                if comp.get("text"):
                    header_text = str(comp.get("text"))
            elif ctype == "BODY" and comp.get("text"):
                body_text = str(comp.get("text"))

    header_placeholders = extract_template_placeholders(header_text) if header_type == "TEXT" else []
    body_placeholders = extract_template_placeholders(body_text)
    expected_body_count = max(body_placeholders) if body_placeholders else 0

    return {
        "template_name": name,
        "header_type": header_type,
        "header_placeholders": header_placeholders,
        "body_placeholders": body_placeholders,
        "expected_body_count": expected_body_count,
        "body_text": body_text,
    }


def validate_and_build_template_components(
    template: Any,
    recipient_name: str = "Customer",
    message_text: Optional[str] = None,
    explicit_params: Optional[List[str]] = None,
    header_media_id: Optional[str] = None,
    header_image_url: Optional[str] = None,
    header_text_param: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Strictly validate header and body parameter counts BEFORE calling Meta Cloud API
    so parameter mismatches (Meta Error 132000) fail fast with a descriptive error.
    """
    req = get_template_requirements(template)
    tname = req["template_name"]
    header_type = req["header_type"]
    expected_body_count = req["expected_body_count"]
    body_placeholders = req["body_placeholders"]

    # Validate contiguous placeholders 1..N when placeholders are used
    if body_placeholders and body_placeholders != list(range(1, expected_body_count + 1)):
        raise TemplateValidationError(
            f"Template '{tname}' has non-contiguous body placeholders {body_placeholders}. "
            "Sync or fix the template definition before sending."
        )

    components: List[Dict[str, Any]] = []

    # 1. Header validation
    if header_type == "IMAGE":
        clean_url = (header_image_url or "").strip()
        clean_media_id = (header_media_id or "").strip()
        if clean_media_id:
            components.append({
                "type": "header",
                "parameters": [{"type": "image", "image": {"id": clean_media_id}}],
            })
        elif clean_url:
            if not (clean_url.startswith("https://") or clean_url.startswith("http://")):
                raise TemplateValidationError(
                    f"Template '{tname}' requires a valid image URL (https://...) or uploaded image media_id."
                )
            components.append({
                "type": "header",
                "parameters": [{"type": "image", "image": {"link": clean_url}}],
            })
        else:
            raise TemplateValidationError(
                f"Template '{tname}' requires an IMAGE header, but no image was uploaded or provided (Meta Error 132000 guard)."
            )
    elif header_type == "NONE":
        if header_media_id or header_image_url:
            raise TemplateValidationError(
                f"Template '{tname}' does not have an IMAGE header (header_type=NONE). "
                "Remove the image attachment or select an image-header template to prevent Meta Error 132000."
            )
    elif header_type == "TEXT" and req["header_placeholders"]:
        hdr_val = sanitize_template_param(header_text_param or recipient_name)
        if not hdr_val:
            raise TemplateValidationError(
                f"Template '{tname}' requires a header text parameter {{{{1}}}}."
            )
        components.append({
            "type": "header",
            "parameters": [{"type": "text", "text": hdr_val}],
        })
    elif header_type in ("DOCUMENT", "VIDEO"):
        if not header_media_id and not header_image_url:
            raise TemplateValidationError(
                f"Template '{tname}' requires a {header_type} header attachment."
            )

    # 2. Body parameter validation (Meta Error 132000 guard)
    resolved_body: List[str] = []
    if explicit_params is not None:
        if len(explicit_params) != expected_body_count:
            raise TemplateValidationError(
                f"Template '{tname}' expects exactly {expected_body_count} body parameter(s), "
                f"but {len(explicit_params)} were provided (Meta Error 132000 guard)."
            )
        for idx, raw_p in enumerate(explicit_params, start=1):
            substituted = (
                str(raw_p or "")
                .replace("{{customer_name}}", recipient_name or "Customer")
                .replace("{{message_text}}", message_text or "")
            )
            cleaned = sanitize_template_param(substituted)
            if not cleaned:
                raise TemplateValidationError(
                    f"Template '{tname}' body parameter {{{{{idx}}}}} cannot be empty after sanitization."
                )
            resolved_body.append(cleaned)
    else:
        if expected_body_count == 0:
            resolved_body = []
        elif expected_body_count == 1:
            cleaned = sanitize_template_param(recipient_name or "Customer")
            if not cleaned:
                raise TemplateValidationError(f"Template '{tname}' parameter {{{{1}}}} cannot be empty.")
            resolved_body = [cleaned]
        elif expected_body_count == 2:
            p1 = sanitize_template_param(recipient_name or "Customer")
            p2 = sanitize_template_param(message_text or "")
            if not p1 or not p2:
                raise TemplateValidationError(
                    f"Template '{tname}' requires 2 body parameters ({{{{1}}}} and {{{{2}}}}); promotional message text cannot be empty."
                )
            resolved_body = [p1, p2]
        else:
            raise TemplateValidationError(
                f"Template '{tname}' requires {expected_body_count} body parameters "
                f"({', '.join('{{' + str(i) + '}}' for i in body_placeholders)}). Provide values for all {expected_body_count} slots."
            )

    if len(resolved_body) != expected_body_count:
        raise TemplateValidationError(
            f"Template '{tname}' parameter count mismatch: expected {expected_body_count}, got {len(resolved_body)}."
        )

    if expected_body_count > 0:
        components.append({
            "type": "body",
            "parameters": [{"type": "text", "text": val} for val in resolved_body],
        })

    return components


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


def is_valid_e164_digits(phone: Any) -> bool:
    """Any valid international/test WhatsApp digit string (8-15 digits) for 1-on-1 Inbox replies."""
    norm = normalize_phone_number(phone)
    return bool(re.match(r"^\d{8,15}$", norm))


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
    async def send_text_message(
        self,
        recipient_phone: str,
        body_text: str,
        client: Optional[httpx.AsyncClient] = None
    ) -> Dict[str, Any]:
        pass

    @abstractmethod
    async def fetch_media_content(self, media_id: str) -> Dict[str, Any]:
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

    async def send_text_message(
        self,
        recipient_phone: str,
        body_text: str,
        client: Optional[httpx.AsyncClient] = None
    ) -> Dict[str, Any]:
        norm_phone = normalize_phone_number(recipient_phone)
        if not is_valid_e164_digits(norm_phone):
            return {
                "success": False,
                "message_id": None,
                "status": "FAILED",
                "failure_reason": f"Invalid WhatsApp phone number: {recipient_phone}",
                "raw_response": {"error": "Invalid phone format"}
            }
        mock_msg_id = f"wamid.HBgM{norm_phone}TEXT{uuid.uuid4().hex[:14]}"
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

    async def fetch_media_content(self, media_id: str) -> Dict[str, Any]:
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180">'
            '<rect width="100%" height="100%" fill="#e2e8f0"/>'
            '<text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" '
            'font-family="sans-serif" font-size="14" fill="#334155">'
            f'Sandbox Media: {media_id[:28]}</text></svg>'
        ).encode("utf-8")
        return {
            "success": True,
            "content": svg,
            "mime_type": "image/svg+xml",
            "filename": f"{media_id}.svg",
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

    async def send_text_message(
        self,
        recipient_phone: str,
        body_text: str,
        client: Optional[httpx.AsyncClient] = None
    ) -> Dict[str, Any]:
        norm_phone = normalize_phone_number(recipient_phone)
        if not is_valid_e164_digits(norm_phone):
            return {
                "success": False,
                "message_id": None,
                "status": "FAILED",
                "failure_reason": f"Invalid WhatsApp phone number: {recipient_phone}",
                "raw_response": {"error": "Invalid format"}
            }

        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": norm_phone,
            "type": "text",
            "text": {
                "preview_url": False,
                "body": body_text,
            },
        }
        headers = {
            "Authorization": f"Bearer {self.api_token}",
            "Content-Type": "application/json",
        }

        async def _send(http_client: httpx.AsyncClient) -> Dict[str, Any]:
            try:
                resp = await http_client.post(self.base_url, json=payload, headers=headers)
                data = resp.json()
                if resp.status_code == 200 and data.get("messages"):
                    msg_id = data["messages"][0]["id"]
                    return {
                        "success": True,
                        "message_id": msg_id,
                        "status": "SUBMITTED",
                        "failure_reason": None,
                        "raw_response": data,
                    }
                error_obj = data.get("error", {}) if isinstance(data, dict) else {}
                return {
                    "success": False,
                    "message_id": None,
                    "status": "FAILED",
                    "error_code": str(error_obj.get("code", resp.status_code)),
                    "failure_reason": error_obj.get("message", f"HTTP {resp.status_code}"),
                    "raw_response": data,
                }
            except Exception as e:
                return {
                    "success": False,
                    "message_id": None,
                    "status": "FAILED",
                    "error_code": "PROVIDER_ERROR",
                    "failure_reason": f"Provider send error ({type(e).__name__})",
                    "raw_response": {"exception_type": type(e).__name__},
                }

        if client is not None:
            return await _send(client)
        async with httpx.AsyncClient(timeout=15.0) as owned_client:
            return await _send(owned_client)

    async def fetch_media_content(self, media_id: str) -> Dict[str, Any]:
        meta_info_url = f"https://graph.facebook.com/{self.version}/{media_id}"
        headers = {"Authorization": f"Bearer {self.api_token}"}
        async with httpx.AsyncClient(timeout=20.0) as client:
            try:
                info_resp = await client.get(meta_info_url, headers=headers)
                info_json = info_resp.json()
                if info_resp.status_code != 200 or not info_json.get("url"):
                    err_msg = (info_json.get("error") or {}).get("message", f"HTTP {info_resp.status_code}")
                    return {"success": False, "failure_reason": err_msg}

                bin_resp = await client.get(info_json["url"], headers=headers)
                if bin_resp.status_code != 200:
                    return {"success": False, "failure_reason": f"Media binary download failed (HTTP {bin_resp.status_code})"}

                return {
                    "success": True,
                    "content": bin_resp.content,
                    "mime_type": info_json.get("mime_type") or bin_resp.headers.get("content-type", "application/octet-stream"),
                    "filename": f"{media_id}",
                }
            except Exception as e:
                return {"success": False, "failure_reason": f"Media proxy error ({type(e).__name__})"}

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
