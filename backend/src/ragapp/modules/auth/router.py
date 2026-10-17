"""Authentication Router: Google SSO, Local Super Admin login, and sessions."""

import logging
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, status

from ragapp.api.deps import DbSession
from ragapp.core.config import get_settings
from ragapp.modules.auth.models import User
from ragapp.modules.auth.repository import (
    AuditLogRepository,
    SystemSettingRepository,
    UserRepository,
)
from ragapp.modules.auth.schemas import (
    AuthConfigResponse,
    AuthResponse,
    GoogleAuthRequest,
    LocalLoginRequest,
    UserProfile,
)
from ragapp.modules.auth.security import (
    create_access_token,
    get_current_user,
    is_allowed_domain,
    verify_password,
)
from ragapp.modules.auth.seed import ensure_superadmin_seeded

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])

GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"


@router.get("/config", response_model=AuthConfigResponse)
async def get_auth_config(session: DbSession) -> AuthConfigResponse:
    """Return public SSO and dynamic branding configuration for Frontend."""
    settings = get_settings()
    try:
        setting_repo = SystemSettingRepository(session)
        sys_setting = await setting_repo.get_settings()

        return AuthConfigResponse(
            google_client_id=settings.google_client_id,
            allowed_domains=sys_setting.allowed_domains,
            app_title=sys_setting.app_title,
            app_subtitle=sys_setting.app_subtitle,
            logo_url=sys_setting.logo_url,
            logo_icon_url=sys_setting.logo_icon_url,
            support_email=sys_setting.support_email,
        )
    except Exception as e:
        logger.warning("Failed to query dynamic settings from DB (%s); returning fallback config", e)
        return AuthConfigResponse(
            google_client_id=settings.google_client_id,
            allowed_domains=settings.auth_allowed_domains,
            app_title="TGL Solutions RAG Pro",
            app_subtitle="RAG Studio Enterprise - Hệ thống tri thức dự án thông minh",
            logo_url="/logo.svg",
            logo_icon_url="/logo-icon.svg",
            support_email="superadmin@tgl-sol.com",
        )


@router.post("/google", response_model=AuthResponse)
async def login_with_google(request: GoogleAuthRequest, session: DbSession) -> AuthResponse:
    """Verify Google OAuth2 ID Token, check approval status, and issue session token."""
    settings = get_settings()

    # Ensure system seed exists
    await ensure_superadmin_seeded(session)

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

    if not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không tìm thấy địa chỉ email trong thông tin Google cung cấp",
        )

    if isinstance(email_verified, str):
        email_verified = email_verified.lower() == "true"

    if email_verified is False:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Địa chỉ email Google chưa được xác thực (Unverified email)",
        )

    if settings.google_client_id:
        aud = google_data.get("aud")
        if aud != settings.google_client_id:
            logger.warning("Audience mismatch: expected %s, got %s", settings.google_client_id, aud)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Google Client ID không khớp với cấu hình hệ thống",
            )

    # 3. Enforce organizational domain restriction dynamically from database configuration
    setting_repo = SystemSettingRepository(session)
    try:
        sys_setting = await setting_repo.get_settings()
        allowed_domains = sys_setting.allowed_domains
    except Exception as e:
        logger.warning("Failed to query allowed domains from DB (%s); using config default", e)
        allowed_domains = settings.auth_allowed_domains

    if not is_allowed_domain(email, allowed_domains):
        allowed_list = ", ".join(f"@{d}" for d in allowed_domains)
        logger.warning("Access denied for unauthorized domain: %s", email)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Tài khoản '{email}' không có quyền truy cập. "
                f"Hệ thống chỉ chấp nhận tài khoản Google Workspace thuộc các tên miền được phép: {allowed_list}"
            ),
        )

    domain = email.split("@")[-1].lower()
    user_repo = UserRepository(session)
    audit_repo = AuditLogRepository(session)
    user = await user_repo.get_by_email(email)

    now = datetime.now(UTC)

    # 4. Check approval status in database
    if not user:
        # Check if pre-configured superadmin or admin
        is_seed_admin = email in settings.auth_admin_emails or email == "admin@tgl-sol.com"
        system_role = "Admin" if is_seed_admin else "Viewer"
        approval_status = "approved" if is_seed_admin else "pending"

        user = User(
            email=email,
            name=name,
            avatar=picture,
            auth_provider="google",
            system_role=system_role,
            approval_status=approval_status,
            approved_by="system" if is_seed_admin else None,
            approved_at=now if is_seed_admin else None,
            department="TGL Solutions",
            domain=domain,
            last_login_at=now if is_seed_admin else None,
        )
        await user_repo.create(user)
        await audit_repo.create(
            user_email=email,
            action="user_registered",
            target_type="user",
            target_id=str(user.id),
            details={"provider": "google", "approval_status": approval_status},
        )
        await session.commit()

        if approval_status == "pending":
            logger.info("New user registered, pending Super Admin approval: %s", email)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Tài khoản của bạn đã được ghi nhận và đang chờ Super Admin phê duyệt.",
            )
    else:
        # User already exists, check status
        if user.approval_status == "pending":
            logger.warning("Pending user attempted login: %s", email)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Tài khoản của bạn đang chờ Super Admin phê duyệt trước khi truy cập hệ thống.",
            )
        if user.approval_status in ("rejected", "suspended"):
            logger.warning("Rejected/suspended user attempted login: %s", email)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Tài khoản của bạn đã bị từ chối hoặc tạm khóa. Vui lòng liên hệ Super Admin.",
            )

        # Approved user - update details and last login
        user.last_login_at = now
        if picture and user.avatar != picture:
            user.avatar = picture
        if name and user.name != name:
            user.name = name
        await user_repo.update(user)
        await session.commit()

    # 5. Issue JWT session token
    user_payload = {
        "sub": str(user.id),
        "email": user.email,
        "name": user.name,
        "avatar": user.avatar,
        "role": user.system_role,
        "department": user.department or "TGL Solutions",
        "domain": user.domain or domain,
    }
    access_token = create_access_token(user_payload)

    user_profile = UserProfile(
        id=str(user.id),
        email=user.email,
        name=user.name,
        avatar=user.avatar,
        role=user.system_role,
        department=user.department or "TGL Solutions",
        domain=user.domain or domain,
    )

    logger.info("User successfully logged in via Google SSO: %s (%s, Role=%s)", email, name, user.system_role)
    return AuthResponse(access_token=access_token, token_type="bearer", user=user_profile)


@router.post("/login", response_model=AuthResponse)
async def login_local(request: LocalLoginRequest, session: DbSession) -> AuthResponse:
    """Authenticate local accounts, such as Super Admin."""
    await ensure_superadmin_seeded(session)

    user_repo = UserRepository(session)
    audit_repo = AuditLogRepository(session)
    identifier = request.username.strip()

    user = await user_repo.get_by_username_or_email(identifier)
    if not user or not user.password_hash or not verify_password(request.password, user.password_hash):
        await audit_repo.create(
            user_email=identifier,
            action="login_failed",
            target_type="auth",
            details={"reason": "invalid_credentials"},
        )
        await session.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Tên đăng nhập hoặc mật khẩu không chính xác",
        )

    if user.approval_status != "approved":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản chưa được kích hoạt hoặc đã bị khóa",
        )

    now = datetime.now(UTC)
    user.last_login_at = now
    await user_repo.update(user)
    await audit_repo.create(
        user_email=user.email,
        action="login_success",
        target_type="auth",
        target_id=str(user.id),
        details={"provider": "local", "role": user.system_role},
    )
    await session.commit()

    user_payload = {
        "sub": str(user.id),
        "email": user.email,
        "name": user.name,
        "avatar": user.avatar,
        "role": user.system_role,
        "department": user.department or "IT & Security",
        "domain": user.domain or "local",
    }
    access_token = create_access_token(user_payload)

    user_profile = UserProfile(
        id=str(user.id),
        email=user.email,
        name=user.name,
        avatar=user.avatar,
        role=user.system_role,
        department=user.department or "IT & Security",
        domain=user.domain or "local",
    )

    logger.info("Local user successfully logged in: %s (%s, Role=%s)", user.username, user.email, user.system_role)
    return AuthResponse(access_token=access_token, token_type="bearer", user=user_profile)


@router.get("/me", response_model=UserProfile)
async def get_my_profile(current_user: UserProfile = Depends(get_current_user)) -> UserProfile:
    """Return the profile of the currently logged-in corporate user."""
    return current_user
