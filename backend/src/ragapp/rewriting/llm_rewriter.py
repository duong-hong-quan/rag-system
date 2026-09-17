"""LLM-based rewrite: bridges informal user phrasing and corpus vocabulary
(proposal §components). Reuses the same `LLMProvider` adapter as generation,
typically configured with a cheaper/faster model (`llm_rewrite_model`) since
this sits on the ~0.3s slice of the latency budget."""

from ragapp.generation.llm_providers.base import LLMProvider
from ragapp.rewriting.prompt_rewriter import expand_query_dates

_REWRITE_PROMPT = (
    "Rewrite the user's question into an effective search query for internal documents and work package tickets.\n"
    "Guidelines:\n"
    "1. Preserve exact keywords, specific dates (e.g. DD/MM/YYYY, YYYY-MM-DD), numbers, ticket IDs, and statuses.\n"
    "2. Bridge informal user phrasing into standard project terminology (task, bug, feature, status, assignee, update).\n"
    "3. Keep the query in the same language as the question (e.g. Vietnamese).\n"
    "4. Output ONLY the rewritten query text, without quotes or explanation.\n\n"
    "Question: {query}\n"
    "Search Query:"
)

_MULTI_TURN_REWRITE_PROMPT = (
    "Given the conversation history and the latest user question, rewrite the latest question "
    "into a standalone search query that preserves all necessary context (resolving pronouns, "
    "specific dates, implicit references, and ticket terminology). Return ONLY the standalone search query without any explanation.\n\n"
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
        rewritten = result.strip()
        # Also ensure both date formats (ISO and local) are present in the final query string
        return expand_query_dates(rewritten)


