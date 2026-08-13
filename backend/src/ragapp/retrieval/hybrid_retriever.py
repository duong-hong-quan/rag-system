"""Runs BM25 and dense retrieval concurrently, each independently access-filtered,
then fuses with RRF (proposal eq. 1)."""

import asyncio

from ragapp.retrieval.access_filter import AccessFilter
from ragapp.retrieval.base import Retriever, ScoredPassage
from ragapp.retrieval.fusion import DEFAULT_RRF_K, reciprocal_rank_fusion


class HybridRetriever:
    def __init__(self, bm25: Retriever, dense: Retriever, rrf_k: int = DEFAULT_RRF_K) -> None:
        self._bm25 = bm25
        self._dense = dense
        self._rrf_k = rrf_k

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        bm25_results, dense_results = await asyncio.gather(
            self._bm25.search(query, access_filter, top_k),
            self._dense.search(query, access_filter, top_k),
        )
        fused = reciprocal_rank_fusion([bm25_results, dense_results], k=self._rrf_k)
        return fused[:top_k]
