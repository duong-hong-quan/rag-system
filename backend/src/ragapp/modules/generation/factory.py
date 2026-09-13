from functools import lru_cache

from ragapp.core.config import get_settings
from ragapp.modules.generation.base import LLMProvider


@lru_cache
def get_llm_provider() -> LLMProvider:
    settings = get_settings()
    if settings.llm_provider == "anthropic":
        from ragapp.modules.generation.anthropic_provider import AnthropicProvider

        return AnthropicProvider()
    if settings.llm_provider == "openai":
        from ragapp.modules.generation.openai_provider import OpenAIProvider

        return OpenAIProvider()
    if settings.llm_provider == "gemini":
        from ragapp.modules.generation.gemini_provider import GeminiProvider

        return GeminiProvider()

    from ragapp.modules.generation.stub_provider import StubLLMProvider

    return StubLLMProvider()
