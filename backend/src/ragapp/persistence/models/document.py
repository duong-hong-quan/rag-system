"""Source document + its access tag, propagated to every chunk at ingestion time
so the tag is available as a hard filter at query time (proposal §components)."""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import JSON, DateTime, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ragapp.persistence.db import Base

if TYPE_CHECKING:
    from ragapp.persistence.models.chunk import Chunk


class Document(Base):
    __tablename__ = "documents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(String(512))
    source_format: Mapped[str] = mapped_column(String(32))  # pdf | docx | markdown | text
    content_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    access_tag: Mapped[str] = mapped_column(String(64), index=True)
    doc_metadata: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    chunks: Mapped[list["Chunk"]] = relationship(
        back_populates="document", cascade="all, delete-orphan"
    )
