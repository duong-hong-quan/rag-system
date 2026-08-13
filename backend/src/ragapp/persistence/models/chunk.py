"""Chunk = the retrievable unit. `access_tag` is denormalized from the parent
DocumentVersion so retrieval queries can filter on it without a join. Chunks
belong to a specific version, not the logical Document — a new version's
ingest creates fresh chunks and leaves prior versions' chunks untouched, so
a citation always points at the exact version whose text was embedded."""

import uuid
from typing import TYPE_CHECKING

from pgvector.sqlalchemy import Vector
from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ragapp.core.config import get_settings
from ragapp.persistence.db import Base

if TYPE_CHECKING:
    from ragapp.persistence.models.document_version import DocumentVersion


class Chunk(Base):
    __tablename__ = "chunks"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_version_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("document_versions.id"), index=True
    )
    chunk_index: Mapped[int] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)
    access_tag: Mapped[str] = mapped_column(String(64), index=True)
    embedding: Mapped[list[float]] = mapped_column(Vector(get_settings().embedding_dim))

    document_version: Mapped["DocumentVersion"] = relationship(back_populates="chunks")

    __table_args__ = ({"sqlite_autoincrement": False},)
