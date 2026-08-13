"""Both lookup methods take an `AccessFilter` and apply it in the WHERE clause
BEFORE any ranking/kNN scoring happens — the persistence-layer half of the
"filter before scoring" invariant (see retrieval/access_filter.py)."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.persistence.models.chunk import Chunk
from ragapp.retrieval.access_filter import AccessFilter


class ChunkRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add_many(self, chunks: list[Chunk]) -> None:
        self._session.add_all(chunks)
        await self._session.flush()

    async def fetch_allowed(self, access_filter: AccessFilter) -> list[Chunk]:
        """All chunks visible to the caller — the pre-filtered corpus BM25
        scores in-memory over. Fine at capstone scale; revisit (e.g. a real
        search engine, see plan §5) if the corpus grows past in-memory BM25."""
        if not access_filter.allowed_tags:
            return []
        result = await self._session.execute(
            select(Chunk).where(Chunk.access_tag.in_(access_filter.allowed_tags))
        )
        return list(result.scalars().all())

    async def search_by_vector(
        self, query_embedding: list[float], access_filter: AccessFilter, top_k: int
    ) -> list[tuple[Chunk, float]]:
        """pgvector kNN, access-tag-filtered before the ORDER BY distance scan."""
        if not access_filter.allowed_tags:
            return []
        distance = Chunk.embedding.cosine_distance(query_embedding)
        stmt = (
            select(Chunk, distance.label("distance"))
            .where(Chunk.access_tag.in_(access_filter.allowed_tags))
            .order_by(distance)
            .limit(top_k)
        )
        result = await self._session.execute(stmt)
        return [(row.Chunk, row.distance) for row in result]
