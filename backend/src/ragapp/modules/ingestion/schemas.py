from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from ragapp.modules.ingestion.jobs import JobStage, JobStatus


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
    stage: JobStage = JobStage.QUEUED
    progress: int = 0
    message: str = "Đang chờ trong hàng đợi..."
    filename: str = ""
    project_id: str = ""


class IngestJobStatusResponse(BaseModel):
    job_id: str
    status: JobStatus
    stage: JobStage = JobStage.QUEUED
    progress: int = 0
    message: str = ""
    filename: str = ""
    project_id: str = ""
    total_chunks: int = 0
    chunks_processed: int = 0
    document_id: str | None = None
    version_id: str | None = None
    error: str | None = None
    created_at: str | None = None
    updated_at: str | None = None


class IngestJobListResponse(BaseModel):
    jobs: list[IngestJobStatusResponse]
    total: int

