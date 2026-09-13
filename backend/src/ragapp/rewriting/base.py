"""list[str] return supports the optional RAG-Fusion multi-query extension
without an interface change later (proposal §rationale)."""

from typing import Protocol


class QueryRewriter(Protocol):
    async def rewrite(
        self, query: str, history: list[dict] | None = None
    ) -> str | list[str]: ...

