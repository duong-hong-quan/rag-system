"""A query must stay inside the caller's own conversations and projects."""

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from ragapp.core import security
from ragapp.core.config import Settings
from ragapp.core.security import CallerIdentity
from ragapp.modules.query_pipeline import router
from ragapp.modules.query_pipeline.schemas import QueryRequest


def _member(email: str = "dev@tgl-sol.com") -> CallerIdentity:
    return CallerIdentity(
        user_id=email, access_tags=["public", "internal"], email=email, role="Member"
    )


def _repo(conversation=None) -> MagicMock:
    repo = MagicMock()
    repo.get = AsyncMock(return_value=conversation)
    repo.create = AsyncMock(
        return_value=SimpleNamespace(id=uuid.uuid4(), project_id=None, messages=[])
    )
    repo.add_message = AsyncMock()
    repo._session.commit = AsyncMock()
    return repo


def _conversation(owner: str, project_id: uuid.UUID | None = None) -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid.uuid4(),
        user_id=owner,
        project_id=project_id,
        messages=[SimpleNamespace(role="user", content="secret question")],
    )


async def _resolve(request: QueryRequest, caller: CallerIdentity, repo: MagicMock):
    return await router._resolve_conversation_and_history(request, caller, repo)


def _assert_nothing_written(repo: MagicMock) -> None:
    repo.create.assert_not_called()
    repo.add_message.assert_not_called()


async def test_another_users_conversation_cannot_be_continued() -> None:
    conversation = _conversation("owner@tgl-sol.com", uuid.uuid4())
    repo = _repo(conversation)
    request = QueryRequest(query="and then?", conversation_id=str(conversation.id))

    with pytest.raises(HTTPException) as exc:
        await _resolve(request, _member(), repo)

    assert exc.value.status_code == 404
    _assert_nothing_written(repo)


async def test_member_must_name_a_project() -> None:
    repo = _repo()

    with pytest.raises(HTTPException) as exc:
        await _resolve(QueryRequest(query="anything"), _member(), repo)

    assert exc.value.status_code == 400
    _assert_nothing_written(repo)


async def test_non_member_is_rejected_before_anything_is_stored(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    denied = AsyncMock(side_effect=HTTPException(status_code=403, detail="no"))
    monkeypatch.setattr(router, "verify_project_access", denied)
    repo = _repo()
    request = QueryRequest(query="anything", project_id=str(uuid.uuid4()))

    with pytest.raises(HTTPException) as exc:
        await _resolve(request, _member(), repo)

    assert exc.value.status_code == 403
    _assert_nothing_written(repo)


async def test_owner_continues_in_the_conversations_project(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    project_id = uuid.uuid4()
    allowed = AsyncMock(return_value=["public", "internal"])
    monkeypatch.setattr(router, "verify_project_access", allowed)
    conversation = _conversation("dev@tgl-sol.com", project_id)
    request = QueryRequest(query="and then?", conversation_id=str(conversation.id))

    _, history, access_filter = await _resolve(request, _member(), _repo(conversation))

    assert history == [{"role": "user", "content": "secret question"}]
    assert access_filter.project_id == project_id


async def test_global_admin_may_query_without_a_project() -> None:
    admin = CallerIdentity(
        user_id="boss@tgl-sol.com", access_tags=["public"], email=None, role="Admin"
    )

    _, _, access_filter = await _resolve(QueryRequest(query="anything"), admin, _repo())

    assert access_filter.project_id is None


def test_demo_user_exemption_ends_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    demo = CallerIdentity(user_id="demo-user", access_tags=["public"])
    assert security.may_query_all_projects(demo)

    prod = Settings(_env_file=None, env="production", auth_jwt_secret="x" * 48)
    monkeypatch.setattr(security, "get_settings", lambda: prod)
    assert not security.may_query_all_projects(demo)
