"""Full-corpus in-memory BM25 (Okapi) over the access-filtered chunks.

Purpose: a TRUE BM25 baseline for RQ1. The production "bm25" retriever is Postgres
full-text search (`ts_rank`, `simple` config), which is not BM25 and so is a weak or
at least differently-behaving baseline. This retriever indexes every visible chunk
(up to `max_chunks`) once per access scope and scores with `rank_bm25`. Intended
for evaluation-sized corpora, not for production serving."""

from rank_bm25 import BM25Okapi
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.passage_factory import passage_from_hit
from ragapp.modules.retrieval.repository import ChunkHit, ChunkRepository
from ragapp.modules.retrieval.tokenizer import tokenize


class FullCorpusBM25Retriever:
    def __init__(
        self, session: AsyncSession, segment_vi: bool = False, max_chunks: int = 50_000
    ) -> None:
        self._chunks = ChunkRepository(session)
        self._segment_vi = segment_vi
        self._max_chunks = max_chunks
        self._index: dict[tuple, tuple[list[ChunkHit], BM25Okapi]] = {}

    async def _get_index(self, access_filter: AccessFilter) -> tuple[list[ChunkHit], BM25Okapi] | None:
        key = (access_filter.allowed_tags, access_filter.project_id)
        if key not in self._index:
            hits = await self._chunks.fetch_allowed(access_filter, limit=self._max_chunks)
            if not hits:
                return None
            corpus = [tokenize(h.chunk.text, self._segment_vi) or ["_"] for h in hits]
            self._index[key] = (hits, BM25Okapi(corpus))
        return self._index[key]

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        built = await self._get_index(access_filter)
        if built is None:
            return []
        hits, bm25 = built
        scores = bm25.get_scores(tokenize(query, self._segment_vi))
        order = sorted(range(len(hits)), key=lambda i: scores[i], reverse=True)[:top_k]
        return [
            passage_from_hit(hits[i], score=float(scores[i]), rank=rank, retriever="bm25_full")
            for rank, i in enumerate(order, start=1)
        ]
