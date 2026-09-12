from collections.abc import AsyncIterator

from openai import AsyncOpenAI

from ragapp.core.config import get_settings
from ragapp.generation.llm_providers.base import int_opt


class GeminiProvider:
    def __init__(self, model: str | None = None) -> None:
        settings = get_settings()
        self._client = AsyncOpenAI(
            api_key=settings.gemini_api_key or "placeholder",
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
        )
        self._model = model or settings.llm_model

    async def complete(self, prompt: str, **opts: object) -> str:
        response = await self._client.chat.completions.create(
            model=self._model,
            max_tokens=int_opt(opts, "max_tokens", 2048),
            messages=[{"role": "user", "content": prompt}],
        )
        return response.choices[0].message.content or ""

    async def stream(self, prompt: str, **opts: object) -> AsyncIterator[str]:
        stream = await self._client.chat.completions.create(
            model=self._model,
            max_tokens=int_opt(opts, "max_tokens", 2048),
            messages=[{"role": "user", "content": prompt}],
            stream=True,
        )
        # `stream=True` guarantees an AsyncStream at runtime; the SDK's
        # overloaded signature can't express that from a dynamic call site.
        async for chunk in stream:  # type: ignore[union-attr]
            delta = chunk.choices[0].delta.content
            if delta:
                yield delta
