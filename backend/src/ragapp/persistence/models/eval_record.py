"""Labelled query -> relevant-passage pairs (proposal §evalmethod): built by two
independent annotators + adjudication, held out for offline evaluation only."""

import uuid

from sqlalchemy import ARRAY, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from ragapp.persistence.db import Base


class EvalQueryPassage(Base):
    __tablename__ = "eval_query_passages"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    query: Mapped[str] = mapped_column(Text)
    relevant_passage_ids: Mapped[list[str]] = mapped_column(ARRAY(String))
    access_tag: Mapped[str] = mapped_column(String(64))
