import uuid
from typing import TYPE_CHECKING, Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ragapp.core.config import get_settings
from ragapp.core.db import Base

if TYPE_CHECKING:
    from ragapp.modules.ingestion.models import DocumentVersion


class Chunk(Base):
    __tablename__ = "chunks"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_version_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("document_versions.id"), index=True
    )
    chunk_index: Mapped[int] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)
    access_tag: Mapped[str] = mapped_column(String(64), index=True)
    # Nullable: chunks keep their text while awaiting re-embedding after a model change.
    embedding: Mapped[list[float] | None] = mapped_column(
        Vector(get_settings().embedding_dim), nullable=True
    )
    # Structured provenance computed at ingestion (see ragapp.modules.citations):
    # {"locator": {...}, "section_path": [...], "sheet_context": {...},
    #  "table": {"headers", "rows", "row_numbers"}, "deprecated": bool, "confidence": float}
    chunk_metadata: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict, server_default="{}"
    )

    document_version: Mapped["DocumentVersion"] = relationship(back_populates="chunks")

    __table_args__ = ({"sqlite_autoincrement": False},)
