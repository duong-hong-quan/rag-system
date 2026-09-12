from functools import lru_cache

from ragapp.core.config import get_settings
from ragapp.generation.llm_providers.base import LLMProvider


@lru_cache
def get_llm_provider() -> LLMProvider:
    settings = get_settings()
    if settings.llm_provider == "anthropic":
        from ragapp.generation.llm_providers.anthropic_provider import AnthropicProvider

        return AnthropicProvider()
    if settings.llm_provider == "openai":
        from ragapp.generation.llm_providers.openai_provider import OpenAIProvider

        return OpenAIProvider()
    if settings.llm_provider == "gemini":
        from ragapp.generation.llm_providers.gemini_provider import GeminiProvider

        return GeminiProvider()

    from ragapp.generation.llm_providers.stub_provider import StubLLMProvider

    return StubLLMProvider()
