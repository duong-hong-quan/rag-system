from unittest.mock import AsyncMock, MagicMock, patch

import openai
import pytest

from ragapp.modules.generation.factory import get_llm_provider
from ragapp.modules.generation.gemini_provider import GeminiProvider


def test_gemini_provider_instantiation(monkeypatch):
    monkeypatch.setenv("RAGAPP_LLM_PROVIDER", "gemini")
    monkeypatch.setenv("RAGAPP_GEMINI_API_KEY", "test-gemini-key")
    monkeypatch.setenv("RAGAPP_LLM_MODEL", "gemini-2.5-flash")

    from ragapp.core.config import get_settings

    get_settings.cache_clear()
    get_llm_provider.cache_clear()

    provider = get_llm_provider()
    assert isinstance(provider, GeminiProvider)
    assert provider._model == "gemini-2.5-flash"


@pytest.mark.asyncio
async def test_gemini_provider_rate_limit(monkeypatch):
    from httpx import Request, Response

    monkeypatch.setenv("RAGAPP_GEMINI_API_KEY", "test-gemini-key")
    provider = GeminiProvider(model="gemini-1.5-flash")

    dummy_request = Request("POST", "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions")
    dummy_response = Response(429, request=dummy_request, json={"error": {"message": "Quota exceeded"}})
    err = openai.RateLimitError(message="Quota exceeded", response=dummy_response, body=None)

    with patch.object(
        provider._client.chat.completions, "create", side_effect=err
    ):
        res = await provider.complete("Hello")
        assert "429 Rate Limit" in res


@pytest.mark.asyncio
async def test_gemini_provider_503_fallback(monkeypatch):
    from httpx import Request, Response

    monkeypatch.setenv("RAGAPP_GEMINI_API_KEY", "test-gemini-key")
    provider = GeminiProvider(model="gemini-3-flash-preview")

    dummy_request = Request("POST", "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions")
    dummy_response = Response(503, request=dummy_request, json={"error": {"code": 503, "message": "This model is currently experiencing high demand"}})
    err_503 = openai.InternalServerError(message="This model is currently experiencing high demand", response=dummy_response, body=None)

    # Success mock for the fallback model
    success_mock = MagicMock()
    choice_mock = MagicMock()
    choice_mock.message.content = "Câu trả lời từ model dự phòng"
    success_mock.choices = [choice_mock]

    # First call (gemini-3-flash-preview) raises 503, second call succeeds with fallback model
    create_mock = AsyncMock(side_effect=[err_503, err_503, success_mock])

    with patch.object(provider._client.chat.completions, "create", create_mock), \
         patch("asyncio.sleep", AsyncMock()):
        res = await provider.complete("Hello")
        assert res == "Câu trả lời từ model dự phòng"
