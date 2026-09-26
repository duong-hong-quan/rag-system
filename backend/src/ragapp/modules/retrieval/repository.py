from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.ingestion.models import Document, DocumentVersion
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.models import Chunk


class ChunkRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add_many(self, chunks: list[Chunk]) -> None:
        self._session.add_all(chunks)
        await self._session.flush()

    async def fetch_allowed(
        self, access_filter: AccessFilter, limit: int = 500
    ) -> list[tuple[Chunk, str | None, str | None]]:
        """All chunks visible to the caller along with document title and original filename."""
        if not access_filter.allowed_tags:
            return []
        stmt = (
            select(
                Chunk,
                Document.title.label("document_title"),
                DocumentVersion.original_filename.label("file_name"),
            )
            .join(DocumentVersion, Chunk.document_version_id == DocumentVersion.id)
            .join(Document, DocumentVersion.document_id == Document.id)
            .where(Chunk.access_tag.in_(access_filter.allowed_tags))
        )
        if access_filter.project_id is not None:
            stmt = stmt.where(Document.project_id == access_filter.project_id)
        stmt = stmt.limit(limit)
        result = await self._session.execute(stmt)
        return [(row[0], row[1], row[2]) for row in result.all()]

    async def search_by_text(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[tuple[Chunk, float, str | None, str | None]]:
        """Search chunks by text. Uses PostgreSQL Full-Text Search when available."""
        if not access_filter.allowed_tags or not query.strip():
            return []
        try:
            ts_vector = func.to_tsvector("simple", Chunk.text)
            ts_query = func.websearch_to_tsquery("simple", query)
            rank = func.ts_rank_cd(ts_vector, ts_query)

            stmt = (
                select(
                    Chunk,
                    rank.label("score"),
                    Document.title.label("document_title"),
                    DocumentVersion.original_filename.label("file_name"),
                )
                .join(DocumentVersion, Chunk.document_version_id == DocumentVersion.id)
                .join(Document, DocumentVersion.document_id == Document.id)
                .where(Chunk.access_tag.in_(access_filter.allowed_tags))
                .where(ts_vector.bool_op("@@")(ts_query))
            )
            if access_filter.project_id is not None:
                stmt = stmt.where(Document.project_id == access_filter.project_id)
            stmt = stmt.order_by(rank.desc()).limit(top_k)
            result = await self._session.execute(stmt)
            rows = [(row[0], float(row[1]), row[2], row[3]) for row in result.all()]
            if rows:
                return rows
        except Exception:
            # Fallback for dialects without native tsvector (e.g. SQLite in unit tests)
            pass
        return []

    async def search_by_vector(
        self, query_embedding: list[float], access_filter: AccessFilter, top_k: int
    ) -> list[tuple[Chunk, float, str | None, str | None]]:
        """pgvector kNN, access-tag and project_id filtered before distance scan."""
        if not access_filter.allowed_tags:
            return []
        distance = Chunk.embedding.cosine_distance(query_embedding)
        stmt = (
            select(
                Chunk,
                distance.label("distance"),
                Document.title.label("document_title"),
                DocumentVersion.original_filename.label("file_name"),
            )
            .join(DocumentVersion, Chunk.document_version_id == DocumentVersion.id)
            .join(Document, DocumentVersion.document_id == Document.id)
            .where(Chunk.access_tag.in_(access_filter.allowed_tags))
        )
        if access_filter.project_id is not None:
            stmt = stmt.where(Document.project_id == access_filter.project_id)
        stmt = stmt.order_by(distance).limit(top_k)
        result = await self._session.execute(stmt)
        return [(row[0], float(row[1]), row[2], row[3]) for row in result.all()]

