import pytest

from ragapp.core.config import get_settings
from ragapp.modules.generation.gemini_provider import FALLBACK_GEMINI_MODELS, GeminiProvider


@pytest.fixture
def fallback(monkeypatch: pytest.MonkeyPatch):
    def set_fallback(value: str) -> GeminiProvider:
        monkeypatch.setenv("RAGAPP_GEMINI_FALLBACK", value)
        monkeypatch.setenv("RAGAPP_GEMINI_API_KEY", "test-key")
        get_settings.cache_clear()
        return GeminiProvider(model="gemini-test-model")

    yield set_fallback
    get_settings.cache_clear()


def test_fallback_disabled_uses_only_configured_model(fallback) -> None:
    assert fallback("false")._get_candidate_models() == ["gemini-test-model"]


def test_fallback_enabled_appends_fallback_models(fallback) -> None:
    models = fallback("true")._get_candidate_models()
    assert models[0] == "gemini-test-model"
    assert set(FALLBACK_GEMINI_MODELS) <= set(models)


def test_provenance_fields_start_empty(fallback) -> None:
    provider = fallback("false")
    assert provider.last_model is None and provider.last_error is None
