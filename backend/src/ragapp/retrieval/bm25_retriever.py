"""BM25 baseline (proposal RQ1 comparison point). Engine choice is an open
risk (plan §5): `rank_bm25` in-memory is a pragmatic MVP start over the
access-filtered candidate set, not a scalable BM25 engine — swap for a real
search engine (OpenSearch/ParadeDB) if the corpus outgrows in-memory scoring."""

from rank_bm25 import BM25Okapi
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.persistence.repositories.chunk_repo import ChunkRepository
from ragapp.retrieval.access_filter import AccessFilter
from ragapp.retrieval.base import ScoredPassage


def _tokenize(text: str) -> list[str]:
    return text.lower().split()


class BM25Retriever:
    def __init__(self, session: AsyncSession) -> None:
        self._chunks = ChunkRepository(session)

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        # Access filter applied here, in the fetch — scoring below only ever
        # sees rows the caller is already allowed to see.
        candidates = await self._chunks.fetch_allowed(access_filter)
        if not candidates:
            return []

        corpus_tokens = [_tokenize(c.text) for c in candidates]
        bm25 = BM25Okapi(corpus_tokens)
        scores = bm25.get_scores(_tokenize(query))

        ranked = sorted(zip(candidates, scores, strict=True), key=lambda cs: cs[1], reverse=True)
        return [
            ScoredPassage(
                passage_id=str(chunk.id),
                document_id=str(chunk.document_version_id),
                text=chunk.text,
                score=float(score),
                access_tag=chunk.access_tag,
                source_rank=rank,
                source_retriever="bm25",
            )
            for rank, (chunk, score) in enumerate(ranked[:top_k], start=1)
        ]
