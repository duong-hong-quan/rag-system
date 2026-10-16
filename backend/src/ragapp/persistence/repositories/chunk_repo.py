"""Both lookup methods take an `AccessFilter` and apply it in the WHERE clause
BEFORE any ranking/kNN scoring happens — the persistence-layer half of the
"filter before scoring" invariant (see retrieval/access_filter.py)."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.persistence.models.chunk import Chunk
from ragapp.persistence.models.document import Document
from ragapp.persistence.models.document_version import DocumentVersion
from ragapp.retrieval.access_filter import AccessFilter


def _sanitize_null_bytes(val: Any) -> Any:
    if isinstance(val, str):
        return val.replace("\x00", "")
    if isinstance(val, dict):
        return {_sanitize_null_bytes(k): _sanitize_null_bytes(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_sanitize_null_bytes(v) for v in val]
    return val


class ChunkRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add_many(self, chunks: list[Chunk]) -> None:
        for chunk in chunks:
            if chunk.text:
                chunk.text = chunk.text.replace("\x00", "")
            if chunk.chunk_metadata:
                chunk.chunk_metadata = _sanitize_null_bytes(chunk.chunk_metadata)
        self._session.add_all(chunks)
        await self._session.flush()

    async def fetch_allowed(self, access_filter: AccessFilter) -> list[Chunk]:
        """All chunks visible to the caller — access_tag and project_id filtered."""
        if not access_filter.allowed_tags:
            return []
        stmt = select(Chunk).where(Chunk.access_tag.in_(access_filter.allowed_tags))
        if access_filter.project_id is not None:
            stmt = (
                stmt.join(DocumentVersion, Chunk.document_version_id == DocumentVersion.id)
                .join(Document, DocumentVersion.document_id == Document.id)
                .where(Document.project_id == access_filter.project_id)
            )
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def search_by_vector(
        self, query_embedding: list[float], access_filter: AccessFilter, top_k: int
    ) -> list[tuple[Chunk, float]]:
        """pgvector kNN, access-tag and project_id filtered before distance scan."""
        if not access_filter.allowed_tags:
            return []
        distance = Chunk.embedding.cosine_distance(query_embedding)
        stmt = (
            select(Chunk, distance.label("distance"))
            .where(Chunk.access_tag.in_(access_filter.allowed_tags))
        )
        if access_filter.project_id is not None:
            stmt = (
                stmt.join(DocumentVersion, Chunk.document_version_id == DocumentVersion.id)
                .join(Document, DocumentVersion.document_id == Document.id)
                .where(Document.project_id == access_filter.project_id)
            )
        stmt = stmt.order_by(distance).limit(top_k)
        result = await self._session.execute(stmt)
        return [(row.Chunk, row.distance) for row in result]
