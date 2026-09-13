from unittest.mock import AsyncMock, patch

import pytest

from ragapp.core.config import Settings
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
    import openai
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
