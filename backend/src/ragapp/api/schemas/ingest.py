from pydantic import BaseModel

from ragapp.ingestion.jobs import JobStatus


class IngestAcceptedResponse(BaseModel):
    job_id: str
    status: JobStatus


class IngestJobStatusResponse(BaseModel):
    job_id: str
    status: JobStatus
    document_id: str | None = None
    version_id: str | None = None
    error: str | None = None
