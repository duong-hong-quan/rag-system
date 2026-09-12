from unittest.mock import AsyncMock, patch

import pytest

from ragapp.core.config import Settings
from ragapp.generation.llm_providers.factory import get_llm_provider
from ragapp.generation.llm_providers.gemini_provider import GeminiProvider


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
async def test_gemini_provider_complete(monkeypatch):
    monkeypatch.setenv("RAGAPP_GEMINI_API_KEY", "test-gemini-key")
    provider = GeminiProvider(model="gemini-2.5-flash")

    mock_choice = AsyncMock()
    mock_choice.message.content = "Test Gemini Response"
    mock_response = AsyncMock()
    mock_response.choices = [mock_choice]

    with patch.object(
        provider._client.chat.completions, "create", new_callable=AsyncMock
    ) as mock_create:
        mock_create.return_value = mock_response

        res = await provider.complete("Hello")
        assert res == "Test Gemini Response"
        mock_create.assert_called_once_with(
            model="gemini-2.5-flash",
            max_tokens=2048,
            messages=[{"role": "user", "content": "Hello"}],
        )
