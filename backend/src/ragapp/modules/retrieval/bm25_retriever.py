from rank_bm25 import BM25Okapi
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.repository import ChunkRepository


def _tokenize(text: str) -> list[str]:
    return text.lower().split()


class BM25Retriever:
    def __init__(self, session: AsyncSession) -> None:
        self._chunks = ChunkRepository(session)

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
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
