"""轻量认证：基于 HMAC-SHA256 的自签 token（零额外依赖）。

- 统一账号登录 → role="user"
- 管理员口令登录 → role="admin"
token = base64url(JSON{role, exp}) + "." + HMAC-SHA256 签名
"""
import base64
import hashlib
import hmac
import json
import time

from .config import JWT_SECRET, TOKEN_TTL

_PREFIX = "prs."


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def _sign(payload_b64: str) -> str:
    mac = hmac.new(JWT_SECRET.encode("utf-8"), payload_b64.encode("utf-8"), hashlib.sha256)
    return _b64url_encode(mac.digest())


def create_token(role: str) -> str:
    payload = {"role": role, "exp": int(time.time()) + TOKEN_TTL}
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = _sign(payload_b64)
    return _PREFIX + payload_b64 + "." + sig


def verify_token(token: str | None) -> dict | None:
    if not token:
        return None
    if token.startswith(_PREFIX):
        token = token[len(_PREFIX):]
    try:
        payload_b64, sig = token.split(".", 1)
    except ValueError:
        return None
    expected = _sign(payload_b64)
    # 防时序攻击的比较
    if not hmac.compare_digest(expected, sig):
        return None
    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except Exception:
        return None
    if payload.get("exp", 0) < int(time.time()):
        return None
    return payload


def check_password(given: str, expected: str) -> bool:
    # 简单等长比较即可，账密为部署时设定
    return hmac.compare_digest(given or "", expected or "")
