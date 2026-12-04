"""Unit tests for Super Admin authentication, seeding, user approval, and RBAC."""

import uuid
from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

from ragapp.core.config import Settings, get_settings
from ragapp.modules.auth.admin_router import (
    approve_user,
    get_system_settings,
    reject_user,
    update_system_settings,
    update_user_status,
)
from ragapp.modules.auth.models import SystemSetting, User
from ragapp.modules.auth.router import get_auth_config, login_local
from ragapp.modules.auth.schemas import (
    LocalLoginRequest,
    SystemSettingsUpdate,
    UserApproveRequest,
    UserProfile,
    UserStatusUpdateRequest,
)
from ragapp.modules.auth.security import hash_password, require_super_admin, verify_password
from ragapp.modules.auth.seed import (
    DEFAULT_SUPERADMIN_USERNAME,
    ensure_superadmin_seeded,
)
from ragapp.modules.identity_project.models import Project, ProjectMember  # noqa: F401


def test_password_hashing_and_verification():
    raw_pwd = "unit-test-password"
    hashed = hash_password(raw_pwd)
    assert hashed.startswith("pbkdf2:sha256:")
    assert verify_password(raw_pwd, hashed) is True
    assert verify_password("wrong-password", hashed) is False


@pytest.mark.asyncio
async def test_ensure_superadmin_seeded(monkeypatch):
    monkeypatch.setattr(get_settings(), "superadmin_password", "unit-test-password")
    mock_session = AsyncMock()
    with patch("ragapp.modules.auth.repository.UserRepository.get_by_username_or_email", return_value=None), \
         patch("ragapp.modules.auth.repository.UserRepository.create") as mock_create:
        mock_create.side_effect = lambda u: u
        seeded = await ensure_superadmin_seeded(mock_session)
        assert seeded is not None
        assert seeded.username == DEFAULT_SUPERADMIN_USERNAME
        assert seeded.system_role == "Super Admin"
        assert seeded.approval_status == "approved"
        assert verify_password("unit-test-password", seeded.password_hash) is True


@pytest.mark.asyncio
async def test_superadmin_is_not_seeded_without_a_configured_password(monkeypatch):
    monkeypatch.setattr(get_settings(), "superadmin_password", None)
    with patch("ragapp.modules.auth.repository.UserRepository.get_by_username_or_email", return_value=None), \
         patch("ragapp.modules.auth.repository.UserRepository.create") as mock_create:
        assert await ensure_superadmin_seeded(AsyncMock()) is None
        mock_create.assert_not_called()


def test_production_rejects_a_short_superadmin_password():
    with pytest.raises(ValueError, match="RAGAPP_SUPERADMIN_PASSWORD"):
        Settings(env="production", auth_jwt_secret="x" * 40, superadmin_password="short")


@pytest.mark.asyncio
async def test_require_super_admin_dependency():
    super_admin_user = UserProfile(
        id="1", email="superadmin@tgl-sol.com", name="Super Admin", role="Super Admin", domain="tgl-sol.com"
    )
    res = await require_super_admin(super_admin_user)
    assert res == super_admin_user

    regular_user = UserProfile(
        id="2", email="user@tgl-sol.com", name="Regular", role="Member", domain="tgl-sol.com"
    )
    with pytest.raises(HTTPException) as exc:
        await require_super_admin(regular_user)
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_login_local_success():
    mock_session = AsyncMock()
    user_id = uuid.uuid4()
    test_user = User(
        id=user_id,
        email="superadmin@tgl-sol.com",
        username="superadmin",
        name="Super Administrator",
        password_hash=hash_password("unit-test-password"),
        auth_provider="local",
        system_role="Super Admin",
        approval_status="approved",
    )

    with patch("ragapp.modules.auth.seed.ensure_superadmin_seeded"), \
         patch("ragapp.modules.auth.repository.UserRepository.get_by_username_or_email", return_value=test_user), \
         patch("ragapp.modules.auth.repository.UserRepository.update"), \
         patch("ragapp.modules.auth.repository.AuditLogRepository.create"):
        req = LocalLoginRequest(username="superadmin", password="unit-test-password")
        mock_req = MagicMock()
        mock_resp = MagicMock()
        resp = await login_local(req, mock_req, mock_resp, mock_session)
        assert resp.access_token is not None
        assert resp.user.email == "superadmin@tgl-sol.com"
        assert resp.user.role == "Super Admin"


@pytest.mark.asyncio
async def test_login_local_wrong_password():
    mock_session = AsyncMock()
    user_id = uuid.uuid4()
    test_user = User(
        id=user_id,
        email="superadmin@tgl-sol.com",
        username="superadmin",
        name="Super Administrator",
        password_hash=hash_password("unit-test-password"),
        auth_provider="local",
        system_role="Super Admin",
        approval_status="approved",
    )

    with patch("ragapp.modules.auth.seed.ensure_superadmin_seeded"), \
         patch("ragapp.modules.auth.repository.UserRepository.get_by_username_or_email", return_value=test_user), \
         patch("ragapp.modules.auth.repository.AuditLogRepository.create"):
        req = LocalLoginRequest(username="superadmin", password="incorrect-password")
        mock_req = MagicMock()
        mock_resp = MagicMock()
        with pytest.raises(HTTPException) as exc:
            await login_local(req, mock_req, mock_resp, mock_session)
        assert exc.value.status_code == 401


@pytest.mark.asyncio
async def test_admin_approve_and_reject_user():
    mock_session = AsyncMock()
    target_id = uuid.uuid4()
    pending_user = User(
        id=target_id,
        email="pending@tgl-sol.com",
        name="Pending Guy",
        auth_provider="google",
        system_role="Viewer",
        approval_status="pending",
        created_at=datetime.now(UTC),
    )
    admin_user = UserProfile(
        id="1", email="superadmin@tgl-sol.com", name="Super", role="Super Admin", domain="tgl-sol.com"
    )

    with patch("ragapp.modules.auth.repository.UserRepository.get_by_id", return_value=pending_user), \
         patch("ragapp.modules.auth.repository.UserRepository.update"), \
         patch("ragapp.modules.auth.repository.AuditLogRepository.create"):
        # Approve
        approve_req = UserApproveRequest(system_role="Member")
        approved_out = await approve_user(target_id, mock_session, approve_req, admin_user)
        assert approved_out.approval_status == "approved"
        assert approved_out.system_role == "Member"
        assert approved_out.approved_by == "superadmin@tgl-sol.com"

        # Reject
        rejected_out = await reject_user(target_id, mock_session, admin_user)
        assert rejected_out.approval_status == "rejected"


@pytest.mark.asyncio
async def test_admin_cannot_self_suspend():
    mock_session = AsyncMock()
    admin_id = uuid.uuid4()
    admin_record = User(
        id=admin_id,
        email="superadmin@tgl-sol.com",
        name="Super Admin",
        auth_provider="local",
        system_role="Super Admin",
        approval_status="approved",
    )
    admin_caller = UserProfile(
        id=str(admin_id), email="superadmin@tgl-sol.com", name="Super", role="Super Admin", domain="tgl-sol.com"
    )

    with patch("ragapp.modules.auth.repository.UserRepository.get_by_id", return_value=admin_record):
        req = UserStatusUpdateRequest(status="suspended")
        with pytest.raises(HTTPException) as exc:
            await update_user_status(admin_id, req, mock_session, admin_caller)
        assert exc.value.status_code == 400
        assert "tự khóa" in exc.value.detail


@pytest.mark.asyncio
async def test_system_settings_get_and_update():
    mock_session = AsyncMock()
    admin_caller = UserProfile(
        id="1", email="superadmin@tgl-sol.com", name="Super", role="Super Admin", domain="tgl-sol.com"
    )

    fake_setting = SystemSetting(
        id=1,
        app_title="Original Title",
        app_subtitle="Original Subtitle",
        logo_url="/logo.svg",
        logo_icon_url="/logo-icon.svg",
        allowed_domains=["tgl-sol.com", "tgl-sol.net"],
        support_email="superadmin@tgl-sol.com",
    )

    with patch("ragapp.modules.auth.repository.SystemSettingRepository.get_settings", return_value=fake_setting), \
         patch("ragapp.modules.auth.repository.AuditLogRepository.create") as mock_audit:
        mock_audit.return_value = None

        # Test GET
        current = await get_system_settings(mock_session, admin_caller)
        assert current.app_title == "Original Title"
        assert current.allowed_domains == ["tgl-sol.com", "tgl-sol.net"]

        # Test PUT
        update_req = SystemSettingsUpdate(
            app_title="New Enterprise RAG",
            app_subtitle="Smart Knowledge Studio",
            logo_url="/custom-logo.svg",
            logo_icon_url="/custom-icon.svg",
            allowed_domains=["customcorp.com", "@partner.org"],
            support_email="admin@customcorp.com",
        )

        with patch("ragapp.modules.auth.repository.SystemSettingRepository.update_settings") as mock_update:
            mock_update.return_value = SystemSetting(
                id=1,
                app_title="New Enterprise RAG",
                app_subtitle="Smart Knowledge Studio",
                logo_url="/custom-logo.svg",
                logo_icon_url="/custom-icon.svg",
                allowed_domains=["customcorp.com", "partner.org"],
                support_email="admin@customcorp.com",
            )
            res = await update_system_settings(update_req, mock_session, admin_caller)
            assert res.app_title == "New Enterprise RAG"
            assert res.allowed_domains == ["customcorp.com", "partner.org"]
            assert res.support_email == "admin@customcorp.com"


@pytest.mark.asyncio
async def test_get_auth_config_returns_dynamic_settings():
    mock_session = AsyncMock()
    fake_setting = SystemSetting(
        id=1,
        app_title="Dynamic RAG Pro",
        app_subtitle="Dynamic Subtitle",
        logo_url="/dynamic-logo.svg",
        logo_icon_url="/dynamic-icon.svg",
        allowed_domains=["dynamic-domain.com"],
        support_email="contact@dynamic-domain.com",
    )

    with patch("ragapp.modules.auth.repository.SystemSettingRepository.get_settings", return_value=fake_setting):
        config_res = await get_auth_config(mock_session)
        assert config_res.app_title == "Dynamic RAG Pro"
        assert config_res.allowed_domains == ["dynamic-domain.com"]
        assert config_res.logo_url == "/dynamic-logo.svg"
        assert config_res.support_email == "contact@dynamic-domain.com"

