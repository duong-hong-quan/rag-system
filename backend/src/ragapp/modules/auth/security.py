"""Security utilities: domain verification, JWT signing, and auth dependencies."""

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Any

from fastapi import HTTPException, Request, Security, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from ragapp.core.config import get_settings
from ragapp.modules.auth.cookies import ACCESS_TOKEN_COOKIE_NAME
from ragapp.modules.auth.schemas import UserProfile

security_bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash a password using PBKDF2-HMAC-SHA256 with 100,000 iterations."""
    salt = os.urandom(16)
    key = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 100_000)
    return f"pbkdf2:sha256:100000${salt.hex()}${key.hex()}"


def verify_password(password: str, hashed: str) -> bool:
    """Verify a plain password against the stored PBKDF2 hash."""
    try:
        parts = hashed.split("$")
        if len(parts) != 3 or not parts[0].startswith("pbkdf2:sha256:"):
            return False
        iterations = int(parts[0].split(":")[-1])
        salt = bytes.fromhex(parts[1])
        expected_key = bytes.fromhex(parts[2])
        computed_key = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
        return hmac.compare_digest(computed_key, expected_key)
    except Exception:
        return False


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
        expires_delta_seconds = settings.auth_jwt_access_expire_minutes * 60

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


def generate_refresh_token() -> str:
    """Generate a cryptographically secure random refresh token string."""
    return secrets.token_urlsafe(48)


def hash_refresh_token(token: str) -> str:
    """Hash a plain refresh token using SHA-256 for secure database storage."""
    return hashlib.sha256(token.strip().encode("utf-8")).hexdigest()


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
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Security(security_bearer),
) -> UserProfile:
    """FastAPI dependency to require an authenticated user with a valid corporate token.
    Supports token retrieval from HttpOnly cookie (rag_access_token) or Authorization Bearer header.
    """
    token: str | None = None
    if credentials and credentials.credentials:
        token = credentials.credentials
    elif request and request.cookies.get(ACCESS_TOKEN_COOKIE_NAME):
        token = request.cookies.get(ACCESS_TOKEN_COOKIE_NAME)

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Yêu cầu đăng nhập để truy cập tài nguyên này",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = verify_access_token(token)
    email = payload.get("email")
    if not email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token không chứa thông tin email hợp lệ",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Ensure email domain is still allowed (allow local superadmin account)
    role = payload.get("role", "Member")
    if not is_allowed_domain(email) and email != "superadmin@tgl-sol.com" and role != "Super Admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản không thuộc tên miền được cấp phép (@tgl-sol.com, @tgl-sol.net)",
        )

    domain = email.split("@")[-1].lower() if "@" in email else "local"
    return UserProfile(
        id=payload.get("sub", email),
        email=email,
        name=payload.get("name", email.split("@")[0]),
        avatar=payload.get("avatar"),
        role=role,
        department=payload.get("department", "General"),
        domain=domain,
    )


async def get_optional_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Security(security_bearer),
) -> UserProfile | None:
    """FastAPI dependency that returns UserProfile if authenticated, else None."""
    token: str | None = None
    if credentials and credentials.credentials:
        token = credentials.credentials
    elif request and request.cookies.get(ACCESS_TOKEN_COOKIE_NAME):
        token = request.cookies.get(ACCESS_TOKEN_COOKIE_NAME)

    if not token:
        return None
    try:
        return await get_current_user(request=request, credentials=credentials)
    except HTTPException:
        return None


async def require_super_admin(
    current_user: UserProfile = Security(get_current_user),
) -> UserProfile:
    """FastAPI dependency requiring Super Admin privileges."""
    role = (current_user.role or "").strip()
    is_super = role in ("Super Admin", "Admin") or current_user.email.lower() in (
        "superadmin@tgl-sol.com",
        "admin@tgl-sol.com",
        "admin@tgl-sol.net",
        "demo-admin",
    )
    if not is_super:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Yêu cầu quyền Super Admin để thực hiện thao tác này",
        )
    return current_user
