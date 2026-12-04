"""TLS settings for OpenProject and the password-setting command."""

from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from ragapp.core.config import get_settings
from ragapp.modules.auth import set_password as command
from ragapp.modules.auth.security import verify_password
from ragapp.modules.openproject_sync.openproject_client import tls_verify


def test_openproject_tls_is_verified_by_default():
    assert get_settings().openproject_verify_tls is True
    assert tls_verify() is True


def test_openproject_tls_can_only_be_disabled_explicitly(monkeypatch):
    monkeypatch.setattr(get_settings(), "openproject_verify_tls", False)
    assert tls_verify() is False


@asynccontextmanager
async def _session():
    yield AsyncMock()


async def test_set_password_updates_the_hash():
    user = MagicMock()
    repo = MagicMock(get_by_username_or_email=AsyncMock(return_value=user), update=AsyncMock())
    with patch.object(command, "session_scope", _session), patch.object(command, "UserRepository", return_value=repo):
        assert await command.set_password("superadmin", "a-long-enough-password") is True
    assert verify_password("a-long-enough-password", user.password_hash)


async def test_set_password_reports_an_unknown_account():
    repo = MagicMock(get_by_username_or_email=AsyncMock(return_value=None))
    with patch.object(command, "session_scope", _session), patch.object(command, "UserRepository", return_value=repo):
        assert await command.set_password("nobody", "a-long-enough-password") is False


async def test_set_password_rejects_a_short_password():
    with pytest.raises(ValueError):
        await command.set_password("superadmin", "short")
