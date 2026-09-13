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

_MULTI_TURN_REWRITE_PROMPT = (
    "Given the conversation history and the latest user question, rewrite the latest question "
    "into a standalone search query that preserves all necessary context (resolving pronouns, "
    "implicit references, and domain terminology). Return ONLY the standalone search query without any explanation.\n\n"
    "Conversation History:\n{history}\n\n"
    "Latest Question: {query}\n\n"
    "Standalone Query:"
)


class LLMRewriter:
    def __init__(self, provider: LLMProvider) -> None:
        self._provider = provider

    async def rewrite(self, query: str, history: list[dict] | None = None) -> str:
        if history and len(history) > 0:
            formatted_history = "\n".join(
                f"{msg.get('role', 'user').capitalize()}: {msg.get('content', '')}"
                for msg in history[-6:]
            )
            prompt = _MULTI_TURN_REWRITE_PROMPT.format(history=formatted_history, query=query)
        else:
            prompt = _REWRITE_PROMPT.format(query=query)
        result = await self._provider.complete(prompt)
        return result.strip()

