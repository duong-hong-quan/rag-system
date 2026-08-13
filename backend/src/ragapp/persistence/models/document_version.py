"""DocumentVersion = one physical upload. Carries everything that used to
live directly on Document (content_hash, access_tag, format, metadata) plus
the S3 object key for view/download. `Chunk`s are version-specific — a new
version does not touch the previous version's chunks (see ingestion/pipeline.py),
so retrieval always cites the exact version whose text was embedded."""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ragapp.persistence.db import Base

if TYPE_CHECKING:
    from ragapp.persistence.models.chunk import Chunk
    from ragapp.persistence.models.document import Document


class DocumentVersion(Base):
    __tablename__ = "document_versions"
    __table_args__ = (
        UniqueConstraint(
            "document_id", "version_number", name="uq_document_versions_document_version"
        ),
        UniqueConstraint("document_id", "content_hash", name="uq_document_versions_document_hash"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("documents.id"), index=True)
    version_number: Mapped[int] = mapped_column(Integer)
    source_format: Mapped[str] = mapped_column(String(32))  # pdf | docx | markdown | text
    content_hash: Mapped[str] = mapped_column(String(64), index=True)
    access_tag: Mapped[str] = mapped_column(String(64), index=True)
    storage_key: Mapped[str] = mapped_column(String(1024))
    original_filename: Mapped[str] = mapped_column(String(512))
    size_bytes: Mapped[int] = mapped_column(Integer)
    doc_metadata: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    document: Mapped["Document"] = relationship(back_populates="versions")
    chunks: Mapped[list["Chunk"]] = relationship(
        back_populates="document_version", cascade="all, delete-orphan"
    )
