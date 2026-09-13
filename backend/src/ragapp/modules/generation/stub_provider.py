"""Deterministic, zero-cost provider for local dev / tests / the fake
end-to-end pipeline (plan §3b step 2) — no network call, no API key needed."""

from collections.abc import AsyncIterator


class StubLLMProvider:
    async def complete(self, prompt: str, **opts: object) -> str:
        return "[stub answer] This is a placeholder response generated without calling a real LLM."

    async def stream(self, prompt: str, **opts: object) -> AsyncIterator[str]:
        for word in (await self.complete(prompt)).split(" "):
            yield word + " "
