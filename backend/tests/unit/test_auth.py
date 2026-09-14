"""Unit tests for authentication, domain verification, and JWT session handling."""

import pytest
from fastapi.testclient import TestClient

from ragapp.main import app
from ragapp.modules.auth.security import (
    create_access_token,
    is_allowed_domain,
    verify_access_token,
)


def test_domain_restriction_logic():
    """Verify that only @tgl-sol.com and @tgl-sol.net are allowed."""
    allowed = ["tgl-sol.com", "tgl-sol.net"]

    # Allowed corporate domains
    assert is_allowed_domain("alex@tgl-sol.com", allowed) is True
    assert is_allowed_domain("ALEX@TGL-SOL.COM", allowed) is True
    assert is_allowed_domain("dev.user@tgl-sol.net", allowed) is True
    assert is_allowed_domain("quan.duong@tgl-sol.com", allowed) is True

    # Denied unauthorized domains
    assert is_allowed_domain("user@gmail.com", allowed) is False
    assert is_allowed_domain("user@yahoo.com", allowed) is False
    assert is_allowed_domain("admin@tgl-solution.com", allowed) is False
    assert is_allowed_domain("evil@tgl-sol.org", allowed) is False
    assert is_allowed_domain("invalid-email", allowed) is False
    assert is_allowed_domain("", allowed) is False


def test_jwt_create_and_verify():
    """Verify HMAC-SHA256 JWT creation and decoding."""
    payload = {"sub": "123", "email": "test@tgl-sol.com", "role": "Admin"}
    token = create_access_token(payload, expires_delta_seconds=3600)
    assert isinstance(token, str)
    assert len(token.split(".")) == 3

    decoded = verify_access_token(token)
    assert decoded["sub"] == "123"
    assert decoded["email"] == "test@tgl-sol.com"
    assert decoded["role"] == "Admin"


def test_auth_config_endpoint():
    """Test /auth/config endpoint returns allowed domains."""
    client = TestClient(app)
    response = client.get("/auth/config")
    assert response.status_code == 200
    data = response.json()
    assert "allowed_domains" in data
    assert "tgl-sol.com" in data["allowed_domains"]
    assert "tgl-sol.net" in data["allowed_domains"]


def test_auth_me_with_valid_token():
    """Test /auth/me returns profile when a valid corporate token is supplied."""
    client = TestClient(app)
    token = create_access_token(
        {"sub": "usr-1", "email": "quan.duong@tgl-sol.com", "name": "Quan Duong", "role": "Admin"}
    )
    response = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200
    data = response.json()
    assert data["email"] == "quan.duong@tgl-sol.com"
    assert data["domain"] == "tgl-sol.com"


def test_auth_me_unauthorized():
    """Test /auth/me without token returns 401."""
    client = TestClient(app)
    response = client.get("/auth/me")
    assert response.status_code == 401
