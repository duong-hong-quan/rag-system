import asyncio
import logging
import random
from collections.abc import AsyncIterator

import openai
from openai import AsyncOpenAI

from ragapp.core.config import get_settings
from ragapp.modules.generation.base import int_opt

logger = logging.getLogger(__name__)

# List of high-availability Gemini models to try in order if the primary model fails or experiences 503/429
FALLBACK_GEMINI_MODELS: list[str] = [
    "gemini-3-flash-preview",
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-flash-latest",
]


def _format_friendly_error(exc: Exception) -> str:
    msg = getattr(exc, "message", str(exc))
    err_str = f"{type(exc).__name__}: {msg}"
    if (
        "503" in err_str
        or "UNAVAILABLE" in err_str
        or "high demand" in err_str.lower()
        or "temporary" in err_str.lower()
    ):
        return (
            "Hệ thống mô hình AI của Google (Gemini) hiện đang bị quá tải tạm thời do lượng truy cập tăng đột biến (503 Service Unavailable / High Demand). "
            "Hệ thống đã tự động thử lại các mô hình dự phòng nhưng chưa thể kết nối. "
            "Vui lòng nhấn nút gửi lại câu hỏi sau vài giây."
        )
    if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str or "quota" in err_str.lower():
        return (
            "Google Gemini API rate limit exceeded (429 Rate Limit / Quota Exceeded). "
            "Vui lòng thử lại sau ít phút hoặc đổi model/API key."
        )
    return f"Đã xảy ra lỗi khi kết nối tới dịch vụ AI của Gemini: {msg}"


class GeminiProvider:
    def __init__(self, model: str | None = None) -> None:
        settings = get_settings()
        self._client = AsyncOpenAI(
            api_key=settings.gemini_api_key or "placeholder",
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            timeout=60.0,
            max_retries=2,
        )
        self._model = model or settings.llm_model
        self._fallback = settings.gemini_fallback
        # Set by complete(): which model answered, and the error if none did (evaluation uses
        # these to record provenance and to avoid scoring an error message as an answer).
        self.last_model: str | None = None
        self.last_error: str | None = None

    def _get_candidate_models(self) -> list[str]:
        candidates = [self._model]
        if not self._fallback:
            return candidates
        for m in FALLBACK_GEMINI_MODELS:
            if m not in candidates:
                candidates.append(m)
        return candidates

    async def complete(self, prompt: str, **opts: object) -> str:
        models = self._get_candidate_models()
        last_exc: Exception | None = None
        max_tokens = int_opt(opts, "max_tokens", 4096)
        self.last_model = None
        self.last_error = None

        for model in models:
            # Try model up to 2 times for transient errors
            for attempt in range(2):
                try:
                    response = await self._client.chat.completions.create(
                        model=model,
                        max_tokens=max_tokens,
                        messages=[{"role": "user", "content": prompt}],
                    )
                    content = response.choices[0].message.content or ""
                    if content:
                        self.last_model = model
                        return content
                    logger.warning("Gemini model '%s' returned empty content, retrying/falling back...", model)
                    break
                except (
                    openai.InternalServerError,
                    openai.RateLimitError,
                    openai.APIConnectionError,
                    openai.APITimeoutError,
                ) as e:
                    last_exc = e
                    logger.warning(
                        "Gemini model '%s' transient error (attempt %d/2): %s",
                        model,
                        attempt + 1,
                        getattr(e, "message", str(e)),
                    )
                    if attempt == 0:
                        await asyncio.sleep(1.0 + random.uniform(0.1, 0.4))
                        continue
                    break
                except openai.APIError as e:
                    last_exc = e
                    status = getattr(e, "status_code", None)
                    if status in (404, 503, 429):
                        logger.warning(
                            "Gemini model '%s' returned status %s, attempting fallback...",
                            model,
                            status,
                        )
                        break
                    logger.error("Gemini API fatal error: %s", e)
                    self.last_error = f"{type(e).__name__}: {e}"[:300]
                    return _format_friendly_error(e)
                except Exception as e:
                    last_exc = e
                    logger.error("Unexpected error in Gemini complete: %s", e)
                    self.last_error = f"{type(e).__name__}: {e}"[:300]
                    return _format_friendly_error(e)

        final = last_exc or Exception("All Gemini models exhausted")
        self.last_error = f"{type(final).__name__}: {final}"[:300]
        return _format_friendly_error(final)

    async def stream(self, prompt: str, **opts: object) -> AsyncIterator[str]:
        models = self._get_candidate_models()
        last_exc: Exception | None = None
        max_tokens = int_opt(opts, "max_tokens", 4096)

        for model in models:
            for attempt in range(2):
                try:
                    stream_obj = await self._client.chat.completions.create(
                        model=model,
                        max_tokens=max_tokens,
                        messages=[{"role": "user", "content": prompt}],
                        stream=True,
                    )
                    yielded_any = False
                    async for chunk in stream_obj:  # type: ignore[union-attr]
                        delta = chunk.choices[0].delta.content if chunk.choices else None
                        if delta:
                            yielded_any = True
                            yield delta
                    if yielded_any:
                        return
                    logger.warning("Gemini stream with model '%s' yielded no content, trying next fallback...", model)
                    break
                except (
                    openai.InternalServerError,
                    openai.RateLimitError,
                    openai.APIConnectionError,
                    openai.APITimeoutError,
                ) as e:
                    last_exc = e
                    logger.warning(
                        "Gemini stream model '%s' transient error (attempt %d/2): %s",
                        model,
                        attempt + 1,
                        getattr(e, "message", str(e)),
                    )
                    if attempt == 0:
                        await asyncio.sleep(1.0 + random.uniform(0.1, 0.4))
                        continue
                    break
                except openai.APIError as e:
                    last_exc = e
                    status = getattr(e, "status_code", None)
                    if status in (404, 503, 429):
                        logger.warning(
                            "Gemini stream model '%s' returned status %s, attempting fallback...",
                            model,
                            status,
                        )
                        break
                    logger.error("Gemini API fatal error during stream: %s", e)
                    yield _format_friendly_error(e)
                    return
                except Exception as e:
                    last_exc = e
                    logger.error("Unexpected error in Gemini stream: %s", e)
                    yield _format_friendly_error(e)
                    return

        yield _format_friendly_error(last_exc or Exception("All Gemini models exhausted"))
