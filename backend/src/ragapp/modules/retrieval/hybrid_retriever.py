from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import Retriever, ScoredPassage
from ragapp.modules.retrieval.fusion import DEFAULT_RRF_K, reciprocal_rank_fusion


class HybridRetriever:
    def __init__(
        self,
        bm25: Retriever,
        dense: Retriever,
        rrf_k: int = DEFAULT_RRF_K,
        bm25_weight: float = 1.0,
        dense_weight: float = 1.0,
    ) -> None:
        self._weights = [bm25_weight, dense_weight]
        self._bm25 = bm25
        self._dense = dense
        self._rrf_k = rrf_k

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        # Oversample candidate pool before fusion to maximize mutual reciprocal agreement
        candidate_k = max(top_k * 2, 50)
        # Sequential on purpose: both retrievers share one AsyncSession, which does not
        # allow concurrent statements.
        bm25_results = await self._bm25.search(query, access_filter, candidate_k)
        dense_results = await self._dense.search(query, access_filter, candidate_k)
        fused = reciprocal_rank_fusion(
            [bm25_results, dense_results], k=self._rrf_k, weights=self._weights
        )
        return fused[:top_k]

