"""Authentication Router: Google SSO and domain-restricted sessions."""

import logging
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, status

from ragapp.core.config import get_settings
from ragapp.modules.auth.schemas import (
    AuthConfigResponse,
    AuthResponse,
    GoogleAuthRequest,
    UserProfile,
)
from ragapp.modules.auth.security import (
    create_access_token,
    get_current_user,
    is_allowed_domain,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])

GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"


@router.get("/config", response_model=AuthConfigResponse)
async def get_auth_config() -> AuthConfigResponse:
    """Return public SSO configuration for Frontend Google Sign-In setup."""
    settings = get_settings()
    return AuthConfigResponse(
        google_client_id=settings.google_client_id,
        allowed_domains=settings.auth_allowed_domains,
    )


@router.post("/google", response_model=AuthResponse)
async def login_with_google(request: GoogleAuthRequest) -> AuthResponse:
    """Verify Google OAuth2 ID Token and authenticate users with @tgl-sol.com or @tgl-sol.net."""
    settings = get_settings()

    if not request.id_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Google ID Token không được để trống",
        )

    # 1. Verify token with Google public endpoint
    async with httpx.AsyncClient(timeout=10.0) as client:
        try:
            resp = await client.get(
                GOOGLE_TOKENINFO_URL,
                params={"id_token": request.id_token.strip()},
            )
        except Exception as e:
            logger.error("Error communicating with Google OAuth API: %s", e)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Không thể kết nối đến máy chủ xác thực Google",
            ) from e

    if resp.status_code != 200:
        logger.warning("Google ID token verification failed: %s", resp.text)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Token xác thực Google không hợp lệ hoặc đã hết hạn",
        )

    google_data: dict[str, Any] = resp.json()

    # 2. Extract user identity
    email = google_data.get("email", "").strip().lower()
    email_verified = google_data.get("email_verified")
    name = google_data.get("name") or email.split("@")[0]
    picture = google_data.get("picture")
    sub = google_data.get("sub") or email

    if not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không tìm thấy địa chỉ email trong thông tin Google cung cấp",
        )

    # Convert string 'true'/'false' if returned as string
    if isinstance(email_verified, str):
        email_verified = email_verified.lower() == "true"

    if email_verified is False:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Địa chỉ email Google chưa được xác thực (Unverified email)",
        )

    # Optional audience check if client ID is configured
    if settings.google_client_id:
        aud = google_data.get("aud")
        if aud != settings.google_client_id:
            logger.warning("Audience mismatch: expected %s, got %s", settings.google_client_id, aud)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Google Client ID không khớp với cấu hình hệ thống",
            )

    # 3. CRITICAL: Enforce organizational domain restriction (@tgl-sol.com, @tgl-sol.net)
    if not is_allowed_domain(email, settings.auth_allowed_domains):
        allowed_list = ", ".join(f"@{d}" for d in settings.auth_allowed_domains)
        logger.warning("Access denied for unauthorized domain: %s", email)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Tài khoản '{email}' không có quyền truy cập. "
                f"Hệ thống chỉ chấp nhận tài khoản Google Workspace thuộc tổ chức: {allowed_list}"
            ),
        )

    domain = email.split("@")[-1].lower()

    # Determine default role (admin for designated admin accounts, else Member)
    role = "Admin" if (email in settings.auth_admin_emails or email.startswith("admin@")) else "Member"

    # 4. Create internal JWT session token
    user_payload = {
        "sub": sub,
        "email": email,
        "name": name,
        "avatar": picture,
        "role": role,
        "department": "TGL Solutions",
        "domain": domain,
    }
    access_token = create_access_token(user_payload)

    user_profile = UserProfile(
        id=sub,
        email=email,
        name=name,
        avatar=picture,
        role=role,
        department="TGL Solutions",
        domain=domain,
    )

    logger.info("User successfully logged in via Google SSO: %s (%s)", email, name)
    return AuthResponse(access_token=access_token, token_type="bearer", user=user_profile)


@router.get("/me", response_model=UserProfile)
async def get_my_profile(current_user: UserProfile = Depends(get_current_user)) -> UserProfile:
    """Return the profile of the currently logged-in corporate user."""
    return current_user
