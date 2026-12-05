"""x-access-tags must not escalate privileges (regression for the header override)."""

import asyncio
import uuid

import pytest
from fastapi import Depends, FastAPI, HTTPException
from fastapi.testclient import TestClient

from ragapp.core import security
from ragapp.core.config import Settings
from ragapp.core.security import (
    CallerIdentity,
    may_query_all_projects,
    resolve_caller_identity,
    verify_project_access,
)
from ragapp.modules.auth.security import create_access_token


def _member_token() -> str:
    return create_access_token({"sub": "u1", "email": "dev@tgl-sol.com", "role": "Member"})


def _resolve(**kw):
    kw.setdefault("authorization", None)
    kw.setdefault("access_cookie", None)
    kw.setdefault("x_user_id", "demo-user")
    kw.setdefault("x_access_tags", None)
    return asyncio.run(resolve_caller_identity(**kw))


def test_header_cannot_add_tags_to_a_token():
    caller = _resolve(authorization=f"Bearer {_member_token()}", x_access_tags="confidential,internal")
    assert caller.access_tags == ["internal"]
    assert "confidential" not in caller.access_tags


def test_header_can_narrow_a_token():
    caller = _resolve(authorization=f"Bearer {_member_token()}", x_access_tags="public")
    assert caller.access_tags == ["public"]


def test_header_identity_works_in_development():
    caller = _resolve(x_user_id="demo-user")
    assert caller.access_tags == ["public", "internal"]


def test_production_rejects_header_only_identity(monkeypatch: pytest.MonkeyPatch):
    prod = Settings(_env_file=None, env="production", auth_jwt_secret="x" * 48)
    monkeypatch.setattr(security, "get_settings", lambda: prod)
    with pytest.raises(HTTPException) as exc:
        _resolve(x_user_id="demo-admin", x_access_tags="confidential")
    assert exc.value.status_code == 401


def _prod(monkeypatch: pytest.MonkeyPatch) -> None:
    prod = Settings(_env_file=None, env="production", auth_jwt_secret="x" * 48)
    monkeypatch.setattr(security, "get_settings", lambda: prod)


def _super_admin_token() -> str:
    return create_access_token({"sub": "1", "email": "superadmin@tgl-sol.com", "role": "Super Admin"})


def test_production_accepts_the_login_cookie_over_http(monkeypatch: pytest.MonkeyPatch):
    """The web client signs in with an HttpOnly cookie and sends no Authorization header."""
    _prod(monkeypatch)
    app = FastAPI()

    @app.post("/who")
    def who(caller: CallerIdentity = Depends(resolve_caller_identity)):
        return {"user": caller.user_id, "tags": caller.access_tags}

    client = TestClient(app)
    client.cookies.set("rag_access_token", _member_token())
    # Spoofed identity headers must be ignored in favour of the token.
    response = client.post("/who", headers={"x-user-id": "demo-admin", "x-access-tags": "confidential,internal"})
    assert response.status_code == 200
    assert response.json() == {"user": "dev@tgl-sol.com", "tags": ["internal"]}
    assert TestClient(app).post("/who").status_code == 401


def test_invalid_cookie_is_rejected(monkeypatch: pytest.MonkeyPatch):
    _prod(monkeypatch)
    with pytest.raises(HTTPException) as exc:
        _resolve(access_cookie="not-a-token")
    assert exc.value.status_code == 401


@pytest.mark.parametrize("source", ["header", "cookie"])
def test_super_admin_is_a_global_admin(monkeypatch: pytest.MonkeyPatch, source: str):
    _prod(monkeypatch)
    token = _super_admin_token()
    kw = {"authorization": f"Bearer {token}"} if source == "header" else {"access_cookie": token}
    caller = _resolve(**kw)
    assert caller.access_tags == ["public", "internal", "confidential"]
    assert may_query_all_projects(caller)
    # Global admins pass without a membership lookup, so no database session is needed.
    assert asyncio.run(verify_project_access(uuid.uuid4(), caller, session=None)) == caller.access_tags
