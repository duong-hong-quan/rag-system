"""No-op reranker: unblocks generation wiring before a real reranker exists,
and doubles as the "no-rerank" ablation arm in the evaluation harness."""

from ragapp.modules.retrieval.base import ScoredPassage


class IdentityReranker:
    async def rerank(
        self, query: str, candidates: list[ScoredPassage], top_k: int
    ) -> list[ScoredPassage]:
        return candidates[:top_k]
