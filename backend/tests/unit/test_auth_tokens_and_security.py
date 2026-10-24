"""Unit tests for HttpOnly cookies, refresh token lifecycle, token rotation, and security headers."""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import Response
from fastapi.testclient import TestClient

from ragapp.main import app
from ragapp.modules.auth.cookies import (
    ACCESS_TOKEN_COOKIE_NAME,
    REFRESH_TOKEN_COOKIE_NAME,
    clear_auth_cookies,
    set_auth_cookies,
)
from ragapp.modules.auth.models import RefreshToken
from ragapp.modules.auth.repository import RefreshTokenRepository
from ragapp.modules.auth.security import (
    create_access_token,
    generate_refresh_token,
    hash_refresh_token,
    verify_access_token,
)


def test_access_token_creation_and_expiration():
    """Verify access token creation with short 15-minute default expiration."""
    payload = {"sub": "user-456", "email": "test@tgl-sol.com", "role": "Member"}
    token = create_access_token(payload, expires_delta_seconds=900)
    assert len(token.split(".")) == 3
    decoded = verify_access_token(token)
    assert decoded["sub"] == "user-456"
    assert decoded["email"] == "test@tgl-sol.com"

    # Test expired token raises 401
    expired_token = create_access_token(payload, expires_delta_seconds=-10)
    with pytest.raises(Exception) as exc_info:
        verify_access_token(expired_token)
    assert "hết hạn" in str(exc_info.value.detail).lower()


def test_refresh_token_generation_and_hashing():
    """Verify generation of cryptographically secure random token and SHA-256 hash."""
    plain1 = generate_refresh_token()
    plain2 = generate_refresh_token()
    assert plain1 != plain2
    assert len(plain1) >= 48

    hash1 = hash_refresh_token(plain1)
    hash2 = hash_refresh_token(plain1)
    hash_diff = hash_refresh_token(plain2)

    assert len(hash1) == 64  # SHA-256 hex digest length
    assert hash1 == hash2  # Deterministic hash for lookup
    assert hash1 != hash_diff


def test_auth_cookies_helpers():
    """Verify set_auth_cookies and clear_auth_cookies manipulate response headers correctly."""
    response = Response()
    set_auth_cookies(response, access_token="access-abc", refresh_token="refresh-xyz")

    set_cookie_headers = response.headers.getlist("set-cookie") if hasattr(response.headers, "getlist") else [response.headers.get("set-cookie", "")]
    all_cookies_str = " ".join(set_cookie_headers)
    assert ACCESS_TOKEN_COOKIE_NAME in all_cookies_str
    assert REFRESH_TOKEN_COOKIE_NAME in all_cookies_str
    assert "httponly" in all_cookies_str.lower()
    assert "samesite=lax" in all_cookies_str.lower()

    # Clear cookies
    clear_resp = Response()
    clear_auth_cookies(clear_resp)
    clear_cookies_str = " ".join(clear_resp.headers.getlist("set-cookie") if hasattr(clear_resp.headers, "getlist") else [clear_resp.headers.get("set-cookie", "")])
    assert ACCESS_TOKEN_COOKIE_NAME in clear_cookies_str
    assert "max-age=0" in clear_cookies_str.lower() or "expires=" in clear_cookies_str.lower()


def test_security_headers_middleware():
    """Verify OWASP security headers are present on all responses."""
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    assert response.headers.get("X-Content-Type-Options") == "nosniff"
    assert response.headers.get("X-Frame-Options") == "SAMEORIGIN"
    assert response.headers.get("X-XSS-Protection") == "1; mode=block"
    assert response.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"


def test_auth_me_with_cookie():
    """Test /auth/me successfully resolves user from HttpOnly access token cookie."""
    client = TestClient(app)
    token = create_access_token(
        {"sub": "usr-cookie", "email": "employee@tgl-sol.com", "name": "Employee Cookie", "role": "Member"}
    )
    # Supply token via cookie instead of Authorization header
    client.cookies.set(ACCESS_TOKEN_COOKIE_NAME, token)
    response = client.get("/auth/me")
    assert response.status_code == 200
    data = response.json()
    assert data["email"] == "employee@tgl-sol.com"
    assert data["name"] == "Employee Cookie"


@pytest.mark.asyncio
async def test_refresh_token_repository_operations():
    """Test RefreshTokenRepository create, get_by_hash, and revoke methods."""
    mock_session = AsyncMock()
    repo = RefreshTokenRepository(mock_session)

    user_id = uuid.uuid4()
    plain_token = generate_refresh_token()
    token_hash = hash_refresh_token(plain_token)
    expires_at = datetime.now(UTC) + timedelta(days=7)

    # 1. Test create
    token_obj = await repo.create(
        user_id=user_id,
        token_hash=token_hash,
        expires_at=expires_at,
        ip_address="127.0.0.1",
        user_agent="Mozilla/5.0",
    )
    assert token_obj.user_id == user_id
    assert token_obj.token_hash == token_hash
    assert token_obj.is_revoked is False
    assert mock_session.add.called
    assert mock_session.flush.called

    # 2. Test revoke
    new_token_id = uuid.uuid4()
    await repo.revoke(token_obj, replaced_by=new_token_id)
    assert token_obj.is_revoked is True
    assert token_obj.replaced_by == new_token_id

    # 3. Test revoke_all_for_user
    tok1 = RefreshToken(user_id=user_id, token_hash="h1", expires_at=expires_at, is_revoked=False)
    tok2 = RefreshToken(user_id=user_id, token_hash="h2", expires_at=expires_at, is_revoked=False)
    mock_result = MagicMock()
    mock_result.scalars.return_value.all.return_value = [tok1, tok2]
    mock_session.execute.return_value = mock_result

    count = await repo.revoke_all_for_user(user_id)
    assert count == 2
    assert tok1.is_revoked is True
    assert tok2.is_revoked is True
