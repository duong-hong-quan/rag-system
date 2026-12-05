import logging
import re
import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import Row, Select, delete, func, select
from sqlalchemy import text as sql_text
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.ingestion.models import Document, DocumentVersion
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.models import Chunk

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ChunkHit:
    """A chunk joined with the document fields every citation needs."""

    chunk: Chunk
    score: float
    document_title: str | None
    file_name: str | None
    logical_document_id: str | None
    source_format: str | None


_DOC_COLUMNS = (
    Document.title.label("document_title"),
    DocumentVersion.original_filename.label("file_name"),
    Document.id.label("logical_document_id"),
    DocumentVersion.source_format.label("source_format"),
)


def _hit(row: Row, score: float) -> ChunkHit:
    return ChunkHit(
        chunk=row[0],
        score=score,
        document_title=row.document_title,
        file_name=row.file_name,
        logical_document_id=str(row.logical_document_id) if row.logical_document_id else None,
        source_format=row.source_format,
    )


def _sanitize_null_bytes(val: Any) -> Any:
    if isinstance(val, str):
        return val.replace("\x00", "")
    if isinstance(val, dict):
        return {_sanitize_null_bytes(k): _sanitize_null_bytes(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_sanitize_null_bytes(v) for v in val]
    return val


def _visible(stmt: Select, access_filter: AccessFilter) -> Select:
    """Joins the document tables and applies the caller's tag and project scope."""
    stmt = (
        stmt.join(DocumentVersion, Chunk.document_version_id == DocumentVersion.id)
        .join(Document, DocumentVersion.document_id == Document.id)
        .where(Chunk.access_tag.in_(access_filter.allowed_tags))
    )
    if access_filter.project_id is not None:
        stmt = stmt.where(Document.project_id == access_filter.project_id)
    return stmt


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

    async def delete_by_version(self, version_id: uuid.UUID) -> int:
        """Deletes all chunks belonging to a document version."""
        stmt = delete(Chunk).where(Chunk.document_version_id == version_id)
        result = await self._session.execute(stmt)
        await self._session.flush()
        return result.rowcount or 0

    async def fetch_allowed(
        self, access_filter: AccessFilter, limit: int = 500
    ) -> list[ChunkHit]:
        """All chunks visible to the caller along with their document fields (score=0)."""
        if not access_filter.allowed_tags:
            return []
        stmt = _visible(select(Chunk, *_DOC_COLUMNS), access_filter).limit(limit)
        result = await self._session.execute(stmt)
        return [_hit(row, 0.0) for row in result.all()]

    async def fetch_allowed_signature(self, access_filter: AccessFilter) -> list[tuple]:
        """Identity of every chunk `fetch_allowed` can see, without text or embeddings.

        One `(chunk id, access_tag, title, file name, source format)` row per chunk, so a
        cache can tell whether what the caller may see has changed."""
        if not access_filter.allowed_tags:
            return []
        stmt = _visible(select(Chunk.id, Chunk.access_tag, *_DOC_COLUMNS), access_filter)
        result = await self._session.execute(stmt)
        return [
            (r.id, r.access_tag, r.document_title, r.file_name, r.source_format)
            for r in result.all()
        ]

    async def search_by_text(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ChunkHit]:
        """Search chunks by text. Uses PostgreSQL Full-Text Search when available."""
        if not access_filter.allowed_tags or not query.strip():
            return []
        try:
            ts_vector = func.to_tsvector("simple", Chunk.text)
            ts_query = func.websearch_to_tsquery("simple", query)
            rank = func.ts_rank_cd(ts_vector, ts_query)

            stmt = (
                select(Chunk, rank.label("score"), *_DOC_COLUMNS)
                .join(DocumentVersion, Chunk.document_version_id == DocumentVersion.id)
                .join(Document, DocumentVersion.document_id == Document.id)
                .where(Chunk.access_tag.in_(access_filter.allowed_tags))
                .where(ts_vector.bool_op("@@")(ts_query))
            )
            if access_filter.project_id is not None:
                stmt = stmt.where(Document.project_id == access_filter.project_id)
            stmt = stmt.order_by(rank.desc()).limit(top_k)
            result = await self._session.execute(stmt)
            rows = [_hit(row, float(row[1])) for row in result.all()]
            if rows:
                return rows

            # Fallback: Relaxed OR-based tsquery across clean terms
            # When websearch AND is too strict for colloquial questions, OR allows
            # technical spec identifiers (e.g. SCREEN-000, Login) to still match.
            raw_terms = [
                re.sub(r"[^\w\-]", "", w)
                for w in query.split()
                if len(re.sub(r"[^\w\-]", "", w)) >= 2
            ]
            terms = [t for t in raw_terms if t and not t.isdigit()][:12]
            if terms:
                # Escape terms with single quotes for to_tsquery
                escaped = [f"'{t}'" for t in terms]
                or_query = func.to_tsquery("simple", " | ".join(escaped))
                or_rank = func.ts_rank_cd(ts_vector, or_query)
                or_stmt = (
                    select(Chunk, or_rank.label("score"), *_DOC_COLUMNS)
                    .join(DocumentVersion, Chunk.document_version_id == DocumentVersion.id)
                    .join(Document, DocumentVersion.document_id == Document.id)
                    .where(Chunk.access_tag.in_(access_filter.allowed_tags))
                    .where(ts_vector.bool_op("@@")(or_query))
                )
                if access_filter.project_id is not None:
                    or_stmt = or_stmt.where(Document.project_id == access_filter.project_id)
                or_stmt = or_stmt.order_by(or_rank.desc()).limit(top_k)
                or_result = await self._session.execute(or_stmt)
                or_rows = [_hit(row, float(row[1])) for row in or_result.all()]
                if or_rows:
                    return or_rows
        except Exception:
            # Fallback for dialects without native tsvector (e.g. SQLite in unit tests)
            logger.debug("Full-text search failed; using the fallback search", exc_info=True)
        return []

    async def search_by_vector(
        self, query_embedding: list[float], access_filter: AccessFilter, top_k: int
    ) -> list[ChunkHit]:
        """pgvector kNN, access-tag and project_id filtered before distance scan."""
        if not access_filter.allowed_tags:
            return []
        distance = Chunk.embedding.cosine_distance(query_embedding)
        stmt = (
            select(Chunk, distance.label("distance"), *_DOC_COLUMNS)
            .join(DocumentVersion, Chunk.document_version_id == DocumentVersion.id)
            .join(Document, DocumentVersion.document_id == Document.id)
            .where(Chunk.access_tag.in_(access_filter.allowed_tags))
            # NULL = awaiting re-embedding after an embedding-model change (migration 0018).
            .where(Chunk.embedding.is_not(None))
        )
        if access_filter.project_id is not None:
            stmt = stmt.where(Document.project_id == access_filter.project_id)
        stmt = stmt.order_by(distance).limit(top_k)
        # HNSW visits ef_search candidates and filters afterwards; with project/tag filters that
        # can return fewer than top_k rows. Iterative scan keeps walking until top_k pass.
        await self._session.execute(sql_text("SET LOCAL hnsw.iterative_scan = strict_order"))
        result = await self._session.execute(stmt)
        # Score carries the cosine distance; the dense retriever converts it to similarity.
        return [_hit(row, float(row[1])) for row in result.all()]

