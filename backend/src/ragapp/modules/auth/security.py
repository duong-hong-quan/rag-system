"""Security utilities: domain verification, JWT signing, and auth dependencies."""

import base64
import hashlib
import hmac
import json
import time
from typing import Any

from fastapi import HTTPException, Security, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from ragapp.core.config import get_settings
from ragapp.modules.auth.schemas import UserProfile

security_bearer = HTTPBearer(auto_error=False)


def is_allowed_domain(email: str, allowed_domains: list[str] | None = None) -> bool:
    """Validate if the email belongs to one of the authorized organizational domains."""
    if not email or "@" not in email:
        return False

    if allowed_domains is None:
        allowed_domains = get_settings().auth_allowed_domains

    # Normalize domains to lowercase and strip whitespace
    normalized_allowed = [d.strip().lower() for d in allowed_domains if d.strip()]
    domain = email.split("@")[-1].strip().lower()

    return domain in normalized_allowed


def base64url_encode(data: bytes) -> str:
    """Base64url encode without padding."""
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("utf-8")


def base64url_decode(data_str: str) -> bytes:
    """Base64url decode with restored padding."""
    rem = len(data_str) % 4
    if rem > 0:
        data_str += "=" * (4 - rem)
    return base64.urlsafe_b64decode(data_str.encode("utf-8"))


def create_access_token(payload_data: dict[str, Any], expires_delta_seconds: int | None = None) -> str:
    """Create a signed HMAC-SHA256 JWT access token."""
    settings = get_settings()
    secret = settings.auth_jwt_secret

    if expires_delta_seconds is None:
        expires_delta_seconds = settings.auth_jwt_expire_minutes * 60

    now = int(time.time())
    payload = payload_data.copy()
    payload["iat"] = now
    payload["exp"] = now + expires_delta_seconds

    header = {"alg": "HS256", "typ": "JWT"}
    header_json = json.dumps(header, separators=(",", ":")).encode("utf-8")
    payload_json = json.dumps(payload, separators=(",", ":")).encode("utf-8")

    unsigned_token = f"{base64url_encode(header_json)}.{base64url_encode(payload_json)}"
    signature = hmac.new(secret.encode("utf-8"), unsigned_token.encode("utf-8"), hashlib.sha256).digest()
    signed_token = f"{unsigned_token}.{base64url_encode(signature)}"

    return signed_token


def verify_access_token(token: str) -> dict[str, Any]:
    """Verify and decode HMAC-SHA256 JWT access token."""
    settings = get_settings()
    secret = settings.auth_jwt_secret

    parts = token.strip().split(".")
    if len(parts) != 3:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token không đúng định dạng",
            headers={"WWW-Authenticate": "Bearer"},
        )

    unsigned_token = f"{parts[0]}.{parts[1]}"
    provided_signature = parts[2]

    expected_signature = base64url_encode(
        hmac.new(secret.encode("utf-8"), unsigned_token.encode("utf-8"), hashlib.sha256).digest()
    )

    if not hmac.compare_digest(provided_signature, expected_signature):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Chữ ký token không hợp lệ",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        payload_raw = base64url_decode(parts[1])
        payload = json.loads(payload_raw.decode("utf-8"))
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Không thể giải mã nội dung token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None

    # Verify expiration
    now = int(time.time())
    exp = payload.get("exp")
    if exp is not None and exp < now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return payload


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Security(security_bearer),
) -> UserProfile:
    """FastAPI dependency to require an authenticated user with a valid corporate token."""
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Yêu cầu đăng nhập để truy cập tài nguyên này",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = verify_access_token(credentials.credentials)
    email = payload.get("email")
    if not email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token không chứa thông tin email hợp lệ",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Ensure email domain is still allowed
    if not is_allowed_domain(email):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản không thuộc tên miền được cấp phép (@tgl-sol.com, @tgl-sol.net)",
        )

    domain = email.split("@")[-1].lower()
    return UserProfile(
        id=payload.get("sub", email),
        email=email,
        name=payload.get("name", email.split("@")[0]),
        avatar=payload.get("avatar"),
        role=payload.get("role", "Member"),
        department=payload.get("department", "General"),
        domain=domain,
    )


async def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Security(security_bearer),
) -> UserProfile | None:
    """FastAPI dependency that returns UserProfile if authenticated, else None."""
    if not credentials or not credentials.credentials:
        return None
    try:
        return await get_current_user(credentials)
    except HTTPException:
        return None
