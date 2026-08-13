from typing import Protocol

from ragapp.retrieval.base import ScoredPassage


class Reranker(Protocol):
    async def rerank(
        self, query: str, candidates: list[ScoredPassage], top_k: int
    ) -> list[ScoredPassage]: ...
