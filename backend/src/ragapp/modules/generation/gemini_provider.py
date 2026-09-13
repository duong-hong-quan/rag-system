import logging
from collections.abc import AsyncIterator

import openai
from openai import AsyncOpenAI

from ragapp.core.config import get_settings
from ragapp.generation.llm_providers.base import int_opt

logger = logging.getLogger(__name__)


class GeminiProvider:
    def __init__(self, model: str | None = None) -> None:
        settings = get_settings()
        self._client = AsyncOpenAI(
            api_key=settings.gemini_api_key or "placeholder",
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
        )
        self._model = model or settings.llm_model

    async def complete(self, prompt: str, **opts: object) -> str:
        try:
            response = await self._client.chat.completions.create(
                model=self._model,
                max_tokens=int_opt(opts, "max_tokens", 4096),
                messages=[{"role": "user", "content": prompt}],
            )
            return response.choices[0].message.content or ""
        except openai.RateLimitError as e:
            logger.error("Gemini API Rate Limit hit: %s", e)
            return (
                "Rất tiếc, tài khoản Google Gemini API đã đạt giới hạn sử dụng (429 Rate Limit / Exceeded Quota). "
                "Vui lòng thử lại sau ít phút hoặc đổi model/API key."
            )
        except openai.APIError as e:
            logger.error("Gemini API error: %s", e)
            return f"Rất tiếc, đã xảy ra lỗi từ API của Gemini: {e.message}"

    async def stream(self, prompt: str, **opts: object) -> AsyncIterator[str]:
        try:
            stream = await self._client.chat.completions.create(
                model=self._model,
                max_tokens=int_opt(opts, "max_tokens", 4096),
                messages=[{"role": "user", "content": prompt}],
                stream=True,
            )
            async for chunk in stream:  # type: ignore[union-attr]
                delta = chunk.choices[0].delta.content
                if delta:
                    yield delta
        except openai.RateLimitError as e:
            logger.error("Gemini API Rate Limit hit during stream: %s", e)
            yield (
                "Rất tiếc, tài khoản Google Gemini API đã đạt giới hạn sử dụng (429 Rate Limit / Exceeded Quota). "
                "Vui lòng thử lại sau ít phút hoặc đổi model/API key."
            )
        except openai.APIError as e:
            logger.error("Gemini API error during stream: %s", e)
            yield f"Rất tiếc, đã xảy ra lỗi từ API của Gemini: {e.message}"
