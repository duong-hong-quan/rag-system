import pytest
from fastapi.testclient import TestClient

from ragapp.core.config import get_settings
from ragapp.generation.llm_providers.factory import get_llm_provider
from ragapp.main import app


from datetime import datetime, timezone
import uuid
from unittest.mock import AsyncMock, MagicMock
from ragapp.persistence.db import get_session
from ragapp.persistence.models.conversation import Conversation, ChatMessage
from ragapp.api.schemas.query import CitationOut

TEST_ID = uuid.UUID("8c07cfec-698c-4378-9259-bc7b5327df72")

async def mock_get_session():
    mock_s = AsyncMock()
    now = datetime.now(timezone.utc)
    dummy_conv = Conversation(
        id=TEST_ID,
        title="Test Thread",
        user_id="demo-user",
        created_at=now,
        updated_at=now,
    )
    dummy_conv.messages = [
        ChatMessage(
            id=uuid.uuid4(),
            conversation_id=TEST_ID,
            role="user",
            content="Test query string",
            created_at=now,
        ),
        ChatMessage(
            id=uuid.uuid4(),
            conversation_id=TEST_ID,
            role="assistant",
            content="Test answer",
            created_at=now,
        ),
    ]
    mock_result = MagicMock()
    mock_result.scalars.return_value.all.return_value = [dummy_conv]
    mock_result.scalar_one_or_none.return_value = dummy_conv
    mock_result.rowcount = 1
    mock_s.execute.return_value = mock_result
    yield mock_s


@pytest.fixture(autouse=True)
def stub_env(monkeypatch):
    monkeypatch.setenv("RAGAPP_LLM_PROVIDER", "stub")
    monkeypatch.setenv("RAGAPP_RETRIEVAL_BACKEND", "stub")
    app.dependency_overrides[get_session] = mock_get_session
    get_settings.cache_clear()
    get_llm_provider.cache_clear()
    yield
    app.dependency_overrides.clear()
    get_settings.cache_clear()
    get_llm_provider.cache_clear()


client = TestClient(app)


def test_conversations_flow():
    # 1. Create a conversation
    resp = client.post(
        "/conversations",
        json={"title": "Test Thread"},
        headers={"x-user-id": "demo-user"},
    )
    assert resp.status_code == 201
    conv = resp.json()
    assert conv["title"] == "Test Thread"

    # 2. Run query using conversation_id
    query_resp = client.post(
        "/query",
        json={"query": "Test query string", "conversation_id": str(TEST_ID)},
        headers={"x-user-id": "demo-user"},
    )
    assert query_resp.status_code == 200
    q_body = query_resp.json()
    assert q_body["conversation_id"] == str(TEST_ID)

    # 3. Get conversation detail
    detail_resp = client.get(
        f"/conversations/{TEST_ID}",
        headers={"x-user-id": "demo-user"},
    )
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert len(detail["messages"]) == 2

    # 4. List user conversations
    list_resp = client.get(
        "/conversations",
        headers={"x-user-id": "demo-user"},
    )
    assert list_resp.status_code == 200

    # 5. Delete conversation
    del_resp = client.delete(
        f"/conversations/{TEST_ID}",
        headers={"x-user-id": "demo-user"},
    )
    assert del_resp.status_code == 204
