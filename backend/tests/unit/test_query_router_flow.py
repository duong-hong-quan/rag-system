"""/query and /query/stream handlers with a faked pipeline and conversation store."""

import asyncio
import json
import uuid
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import Response

from ragapp.core.security import CallerIdentity
from ragapp.modules.citations.schemas import CitationOut
from ragapp.modules.query_pipeline import router as r
from ragapp.modules.query_pipeline.schemas import QueryRequest

# An admin may query without a project; member restrictions are covered in test_query_scope.
CALLER = CallerIdentity(user_id="u1", access_tags=["public"], role="Admin")
CITATION = CitationOut(
    marker_index=1, passage_id="p", document_id="d", snippet="s", access_tag="public"
)


class FakeRepo:
    def __init__(self, session, conversation=None):
        self._session = session
        self.conversation = conversation
        self.created: list[dict] = []
        self.messages: list[dict] = []
        self.get = AsyncMock(return_value=conversation)

    async def create(self, **kwargs):
        self.created.append(kwargs)
        return SimpleNamespace(
            id=kwargs["conversation_id"] or uuid.uuid4(),
            project_id=kwargs["project_id"],
            messages=[],
        )

    async def add_message(self, **kwargs):
        self.messages.append(kwargs)
        return SimpleNamespace(id=f"msg-{len(self.messages)}")


def _session():
    session = MagicMock()
    session.commit = AsyncMock()
    return session


@pytest.fixture
def env(monkeypatch):
    session = _session()
    repo = FakeRepo(session)
    verify = AsyncMock(return_value=["public", "confidential"])
    timings = MagicMock()
    monkeypatch.setattr(r, "ConversationRepository", lambda s: repo)
    monkeypatch.setattr(r, "verify_project_access", verify)
    monkeypatch.setattr(r, "record_query_timings", timings)
    return SimpleNamespace(session=session, repo=repo, verify=verify, timings=timings)


def _result(**overrides):
    values = dict(
        answer="Answer [1]",
        citations=[CITATION],
        abstained=False,
        confidence=0.8,
        cache_hit=False,
        stage_timings_ms={"total": 12.0},
    )
    values.update(overrides)
    return SimpleNamespace(**values)


async def test_new_conversation_gets_truncated_title_and_caller_tags(env):
    pipeline = SimpleNamespace(run=AsyncMock(return_value=_result()))
    response = Response()
    request = QueryRequest(query="  " + "x" * 50, conversation_id="bad-id", project_id="bad-id")

    out = await r.run_query(request, response, CALLER, env.session, pipeline)

    assert env.repo.created == [
        {"title": "x" * 40 + "...", "user_id": "u1", "conversation_id": None, "project_id": None}
    ]
    env.verify.assert_not_awaited()
    access = pipeline.run.await_args.args[1]
    assert (access.allowed_tags, access.project_id) == (("public",), None)
    assert pipeline.run.await_args.kwargs["conversation_history"] == []
    assert [m["role"] for m in env.repo.messages] == ["user", "assistant"]
    assert env.repo.messages[1]["citations"][0]["passage_id"] == "p"
    assert response.headers["X-RAG-Cache"] == "MISS"
    assert (out.answer, out.query_id, out.citations[0].snippet) == ("Answer [1]", "msg-2", "s")
    env.timings.assert_called_once_with({"total": 12.0})
    assert env.session.commit.await_count == 2


async def test_existing_conversation_supplies_history_and_project_tags(env):
    project_id, conversation_id = uuid.uuid4(), uuid.uuid4()
    messages = [
        SimpleNamespace(role="user", content="earlier"),
        SimpleNamespace(role="assistant", content="reply"),
        SimpleNamespace(role="system", content="hidden"),
        SimpleNamespace(role="assistant", content=""),
    ]
    conversation = SimpleNamespace(
        id=conversation_id, user_id="u1", project_id=None, messages=messages
    )
    env.repo.get.return_value = conversation
    pipeline = SimpleNamespace(run=AsyncMock(return_value=_result(cache_hit=True)))
    response = Response()
    request = QueryRequest(
        query="again", conversation_id=str(conversation_id), project_id=str(project_id)
    )

    out = await r.run_query(request, response, CALLER, env.session, pipeline)

    env.repo.get.assert_awaited_once_with(conversation_id)
    assert env.repo.created == []
    assert conversation.project_id == project_id
    env.verify.assert_awaited_once_with(project_id, CALLER, env.session)
    access = pipeline.run.await_args.args[1]
    assert (access.allowed_tags, access.project_id) == (("public", "confidential"), project_id)
    assert pipeline.run.await_args.kwargs["conversation_history"] == [
        {"role": "user", "content": "earlier"},
        {"role": "assistant", "content": "reply"},
    ]
    assert response.headers["X-RAG-Cache"] == "HIT"
    assert out.conversation_id == str(conversation_id)


async def test_conversation_project_is_enforced_when_request_omits_it(env):
    project_id = uuid.uuid4()
    env.repo.get.return_value = SimpleNamespace(
        id=uuid.uuid4(), user_id="u1", project_id=project_id, messages=[]
    )
    env.verify.side_effect = PermissionError("not a member")
    pipeline = SimpleNamespace(run=AsyncMock())

    with pytest.raises(PermissionError):
        await r.run_query(
            QueryRequest(query="q", conversation_id=str(uuid.uuid4())),
            Response(),
            CALLER,
            env.session,
            pipeline,
        )

    env.verify.assert_awaited_once_with(project_id, CALLER, env.session)
    pipeline.run.assert_not_awaited()


# --- streaming ------------------------------------------------------------------


def _done_event(**overrides):
    event = dict(
        type="done",
        answer="Xin chào [1]",
        citations=[CITATION],
        abstained=False,
        confidence=0.7,
        stage_timings_ms={"total": 5.0},
    )
    event.update(overrides)
    return event


def _pipeline(events, cached=False, error=None):
    async def run_stream(query, access_filter, conversation_history):
        for event in events:
            yield event
        if error:
            raise error

    return SimpleNamespace(run_stream=run_stream, has_cached_result=MagicMock(return_value=cached))


async def _stream(env, pipeline):
    response = await r.run_query_stream(QueryRequest(query="q"), CALLER, env.session, pipeline)
    chunks = [chunk async for chunk in response.body_iterator]
    assert all(c.startswith("data: ") and c.endswith("\n\n") for c in chunks)
    return response, [json.loads(c[len("data: ") :]) for c in chunks]


def _patch_scope(monkeypatch, repo_for_stream=None, error=None):
    @asynccontextmanager
    async def scope():
        if error:
            raise error
        yield repo_for_stream._session

    monkeypatch.setattr(r, "session_scope", scope)


async def test_stream_forwards_events_and_saves_answer_in_its_own_session(env, monkeypatch):
    stream_repo = FakeRepo(_session())
    _patch_scope(monkeypatch, stream_repo)
    monkeypatch.setattr(
        r, "ConversationRepository", lambda s: env.repo if s is env.session else stream_repo
    )
    events = [{"type": "token", "text": "Xin"}, _done_event(cache_hit=True)]

    response, payloads = await _stream(env, _pipeline(events, cached=True))

    assert response.media_type == "text/event-stream"
    assert response.headers["x-rag-cache"] == "HIT"
    assert payloads[0] == {"type": "token", "text": "Xin"}
    done = payloads[1]
    assert (done["answer"], done["query_id"], done["cache_hit"]) == ("Xin chào [1]", "msg-1", True)
    assert done["citations"][0]["marker_index"] == 1
    assert [m["role"] for m in env.repo.messages] == ["user"]
    assert [m["content"] for m in stream_repo.messages] == ["Xin chào [1]"]
    stream_repo._session.commit.assert_awaited_once()
    env.timings.assert_called_once_with({"total": 5.0})


async def test_stream_falls_back_to_request_session_when_saving_fails(env, monkeypatch):
    _patch_scope(monkeypatch, error=RuntimeError("pool closed"))

    response, payloads = await _stream(env, _pipeline([_done_event()]))

    assert response.headers["x-rag-cache"] == "MISS"
    assert payloads[0]["query_id"] == "msg-2"
    assert payloads[0]["cache_hit"] is False
    assert [m["role"] for m in env.repo.messages] == ["user", "assistant"]


async def test_stream_still_delivers_the_answer_when_nothing_can_be_saved(env, monkeypatch):
    _patch_scope(monkeypatch, error=RuntimeError("pool closed"))
    env.session.commit.side_effect = [None, RuntimeError("session closed")]

    _, payloads = await _stream(env, _pipeline([_done_event()]))

    assert payloads[0]["answer"] == "Xin chào [1]"
    assert payloads[0]["query_id"] == ""


async def test_stream_ends_quietly_when_the_client_disconnects(env):
    pipeline = _pipeline([{"type": "token", "text": "a"}], error=asyncio.CancelledError())

    _, payloads = await _stream(env, pipeline)

    assert payloads == [{"type": "token", "text": "a"}]
    assert [m["role"] for m in env.repo.messages] == ["user"]
