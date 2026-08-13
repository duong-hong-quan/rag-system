from datetime import datetime

from pydantic import BaseModel, Field


class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str | None = None


class ProjectOut(BaseModel):
    id: str
    name: str
    description: str | None
    created_at: datetime


class DocumentSummaryOut(BaseModel):
    """One row per logical document — the "document history" list for a
    project. Latest-version fields are None if a document somehow has no
    versions (shouldn't happen via the API, but the type stays honest)."""

    id: str
    title: str
    version_count: int
    latest_version_number: int | None
    latest_access_tag: str | None
    latest_uploaded_at: datetime | None
