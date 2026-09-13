"""Provider-agnostic LLM adapter (proposal §rationale: "support both [hosted
and self-hosted] behind an abstraction"). Reused by the rewriting stage with
a cheaper model. Swapping Anthropic <-> OpenAI <-> a self-hosted endpoint for
confidential deployments never touches calling code."""

from collections.abc import AsyncIterator
from typing import Protocol


class LLMProvider(Protocol):
    async def complete(self, prompt: str, **opts: object) -> str: ...

    def stream(self, prompt: str, **opts: object) -> AsyncIterator[str]: ...


def int_opt(opts: dict[str, object], key: str, default: int) -> int:
    """Narrows a `**opts: object` value to int for provider implementations —
    keeps the Protocol's kwarg type loose while call sites stay type-safe."""
    value = opts.get(key, default)
    return value if isinstance(value, int) else default
