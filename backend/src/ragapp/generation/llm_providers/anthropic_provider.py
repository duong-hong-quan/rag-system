from collections.abc import AsyncIterator

from anthropic import AsyncAnthropic

from ragapp.core.config import get_settings
from ragapp.generation.llm_providers.base import int_opt


class AnthropicProvider:
    def __init__(self, model: str | None = None) -> None:
        settings = get_settings()
        self._client = AsyncAnthropic(api_key=settings.anthropic_api_key)
        self._model = model or settings.llm_model

    async def complete(self, prompt: str, **opts: object) -> str:
        response = await self._client.messages.create(
            model=self._model,
            max_tokens=int_opt(opts, "max_tokens", 1024),
            messages=[{"role": "user", "content": prompt}],
        )
        return "".join(block.text for block in response.content if block.type == "text")

    async def stream(self, prompt: str, **opts: object) -> AsyncIterator[str]:
        async with self._client.messages.stream(
            model=self._model,
            max_tokens=int_opt(opts, "max_tokens", 1024),
            messages=[{"role": "user", "content": prompt}],
        ) as stream:
            async for text in stream.text_stream:
                yield text
