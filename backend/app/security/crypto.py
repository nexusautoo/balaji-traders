import base64
import hashlib
import hmac
import secrets
from typing import Tuple

_ENC_PREFIX = "enc:v1:"


def _derive_keys(master_secret: str) -> Tuple[bytes, bytes]:
    raw = (master_secret or "").encode("utf-8")
    enc_key = hashlib.sha256(b"balaji-enc-v1:" + raw).digest()
    mac_key = hashlib.sha256(b"balaji-mac-v1:" + raw).digest()
    return enc_key, mac_key


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hashlib.sha256(enc_key + nonce + counter.to_bytes(4, "big")).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def encrypt_secret(plaintext: str, master_secret: str) -> str:
    """Encrypt a secret at rest using authenticated SHA-256 CTR + HMAC-SHA256."""
    text = (plaintext or "").strip()
    if not text:
        return ""
    if text.startswith(_ENC_PREFIX):
        return text

    enc_key, mac_key = _derive_keys(master_secret)
    nonce = secrets.token_bytes(16)
    pt_bytes = text.encode("utf-8")
    stream = _keystream(enc_key, nonce, len(pt_bytes))
    ciphertext = bytes(a ^ b for a, b in zip(pt_bytes, stream))
    tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    token = base64.urlsafe_b64encode(nonce + ciphertext + tag).decode("ascii")
    return f"{_ENC_PREFIX}{token}"


def decrypt_secret(stored_value: str, master_secret: str) -> str:
    """Decrypt an at-rest secret; returns legacy unprefixed values cleanly until rotated."""
    text = (stored_value or "").strip()
    if not text:
        return ""
    if not text.startswith(_ENC_PREFIX):
        return text

    raw_b64 = text[len(_ENC_PREFIX):]
    try:
        blob = base64.urlsafe_b64decode(raw_b64.encode("ascii"))
    except Exception:
        return ""
    if len(blob) < 48:  # 16 nonce + >=0 ct + 32 tag
        return ""

    nonce = blob[:16]
    tag = blob[-32:]
    ciphertext = blob[16:-32]

    enc_key, mac_key = _derive_keys(master_secret)
    expected_tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected_tag):
        return ""

    stream = _keystream(enc_key, nonce, len(ciphertext))
    pt_bytes = bytes(a ^ b for a, b in zip(ciphertext, stream))
    try:
        return pt_bytes.decode("utf-8")
    except Exception:
        return ""
