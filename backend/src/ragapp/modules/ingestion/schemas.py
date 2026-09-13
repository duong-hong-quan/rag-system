from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from ragapp.modules.ingestion.jobs import JobStatus


class DocumentVersionOut(BaseModel):
    id: str
    version_number: int
    access_tag: str
    original_filename: str
    source_format: str
    size_bytes: int
    created_at: datetime


FileDisposition = Literal["inline", "attachment"]


class FileUrlOut(BaseModel):
    url: str
    expires_in_seconds: int


class IngestAcceptedResponse(BaseModel):
    job_id: str
    status: JobStatus


class IngestJobStatusResponse(BaseModel):
    job_id: str
    status: JobStatus
    document_id: str | None = None
    version_id: str | None = None
    error: str | None = None
