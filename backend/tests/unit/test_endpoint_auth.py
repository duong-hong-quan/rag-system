"""Data endpoints must reject anonymous callers and non-members."""

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from ragapp.core import security
from ragapp.core.config import Settings
from ragapp.core.db import get_session
from ragapp.main import create_app
from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.ingestion import router as ingestion

# Routes that are meant to be reachable without signing in.
PUBLIC_PATHS = {
    "/health",
    "/health/ready",
    "/auth/config",
    "/auth/google",
    "/auth/login",
    "/auth/refresh",
    "/auth/logout",
}


def _protected_routes():
    # The OpenAPI schema lists every route, however the routers were nested.
    for path, operations in create_app().openapi()["paths"].items():
        if path.removeprefix("/api") in PUBLIC_PATHS:
            continue
        for method in operations:
            yield method.upper(), path


def _concrete(path: str) -> str:
    out = []
    for part in path.split("/"):
        out.append(str(uuid.uuid4()) if part.startswith("{") else part)
    return "/".join(out)


@pytest.fixture
def anonymous_client(monkeypatch: pytest.MonkeyPatch):
    prod = Settings(_env_file=None, env="production", auth_jwt_secret="x" * 48)
    monkeypatch.setattr(security, "get_settings", lambda: prod)
    app = create_app()

    async def fake_session():
        yield MagicMock()

    app.dependency_overrides[get_session] = fake_session
    return TestClient(app, raise_server_exceptions=False)


def test_route_list_is_not_empty():
    assert len(list(_protected_routes())) > 40


@pytest.mark.parametrize(("method", "path"), list(_protected_routes()))
def test_anonymous_request_is_unauthorised(anonymous_client, method, path):
    response = anonymous_client.request(method, _concrete(path), json={})
    assert response.status_code == 401, f"{method} {path} -> {response.status_code}"


async def test_non_member_cannot_read_a_document(monkeypatch: pytest.MonkeyPatch):
    denied = AsyncMock(side_effect=HTTPException(status_code=403, detail="no"))
    monkeypatch.setattr(ingestion, "check_project_membership", denied)
    doc = SimpleNamespace(project_id=uuid.uuid4())
    user = UserProfile(id="u", email="x@tgl-sol.com", name="X", role="Member", domain="tgl-sol.com")

    with pytest.raises(HTTPException) as exc:
        await ingestion._require_document_read(doc, user, MagicMock())
    assert exc.value.status_code == 403
