"""LLM-based rewrite: bridges informal user phrasing and corpus vocabulary
(proposal §components). Reuses the same `LLMProvider` adapter as generation,
typically configured with a cheaper/faster model (`llm_rewrite_model`) since
this sits on the ~0.3s slice of the latency budget."""

from ragapp.generation.llm_providers.base import LLMProvider

_REWRITE_PROMPT = (
    "Rewrite the user's question into a concise search query using terminology "
    "likely to appear in formal internal documents. Return only the rewritten "
    "query, no explanation.\n\nQuestion: {query}"
)


class LLMRewriter:
    def __init__(self, provider: LLMProvider) -> None:
        self._provider = provider

    async def rewrite(self, query: str) -> str:
        result = await self._provider.complete(_REWRITE_PROMPT.format(query=query))
        return result.strip()
