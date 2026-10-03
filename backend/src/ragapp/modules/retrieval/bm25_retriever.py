from rank_bm25 import BM25Okapi
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.passage_factory import passage_from_hit
from ragapp.modules.retrieval.repository import ChunkRepository


def _tokenize(text: str) -> list[str]:
    return text.lower().split()


class BM25Retriever:
    def __init__(self, session: AsyncSession) -> None:
        self._chunks = ChunkRepository(session)

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        # 1. Primary: PostgreSQL native Full-Text Search with index
        db_hits = await self._chunks.search_by_text(query, access_filter, top_k)
        if db_hits:
            return [
                passage_from_hit(hit, score=hit.score, rank=rank, retriever="bm25")
                for rank, hit in enumerate(db_hits, start=1)
            ]

        # 2. Secondary fallback: in-memory BM25Okapi (safe candidate pool of max 500 chunks)
        candidates = await self._chunks.fetch_allowed(access_filter, limit=500)
        if not candidates:
            return []

        corpus_tokens = [_tokenize(hit.chunk.text) for hit in candidates]
        bm25 = BM25Okapi(corpus_tokens)
        scores = bm25.get_scores(_tokenize(query))

        ranked = sorted(zip(candidates, scores, strict=True), key=lambda cs: cs[1], reverse=True)
        return [
            passage_from_hit(hit, score=float(score), rank=rank, retriever="bm25")
            for rank, (hit, score) in enumerate(ranked[:top_k], start=1)
        ]
