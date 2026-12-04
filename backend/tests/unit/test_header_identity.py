"""x-access-tags must not escalate privileges (regression for the header override)."""

import asyncio

import pytest
from fastapi import HTTPException

from ragapp.core import security
from ragapp.core.config import Settings
from ragapp.core.security import resolve_caller_identity
from ragapp.modules.auth.security import create_access_token


def _member_token() -> str:
    return create_access_token({"sub": "u1", "email": "dev@tgl-sol.com", "role": "Member"})


def _resolve(**kw):
    kw.setdefault("authorization", None)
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
