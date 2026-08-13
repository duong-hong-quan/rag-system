import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Form, HTTPException, UploadFile

from ragapp.api.deps import DbSession
from ragapp.api.schemas.ingest import IngestAcceptedResponse, IngestJobStatusResponse
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.ingestion.chunking.fixed_window import FixedWindowChunker
from ragapp.ingestion.jobs import (
    JobStatus,
    create_job,
    get_job,
    mark_done,
    mark_failed,
    mark_running,
)
from ragapp.ingestion.pipeline import IngestionPipeline

router = APIRouter(prefix="/ingest", tags=["ingest"])


async def _run_ingestion(
    job_id: str,
    session,
    project_id: uuid.UUID,
    filename: str,
    file_bytes: bytes,
    access_tag: str,
    document_id: uuid.UUID | None,
) -> None:
    mark_running(job_id)
    try:
        pipeline = IngestionPipeline(session, FixedWindowChunker(), get_embedder())
        version = await pipeline.ingest(project_id, filename, file_bytes, access_tag, document_id)
        mark_done(job_id, str(version.document_id), str(version.id))
    except Exception as exc:  # noqa: BLE001 - surfaced via job status, not a 500
        mark_failed(job_id, str(exc))


@router.post("", response_model=IngestAcceptedResponse, status_code=202)
async def ingest_document(
    background_tasks: BackgroundTasks,
    session: DbSession,
    file: UploadFile,
    project_id: Annotated[uuid.UUID, Form()],
    access_tag: Annotated[str, Form()],
    document_id: Annotated[uuid.UUID | None, Form()] = None,
) -> IngestAcceptedResponse:
    """`document_id` omitted -> a new document (version 1) in the project;
    `document_id` set -> a new version of that existing document."""
    file_bytes = await file.read()
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    job = create_job()
    background_tasks.add_task(
        _run_ingestion,
        job.job_id,
        session,
        project_id,
        file.filename,
        file_bytes,
        access_tag,
        document_id,
    )
    return IngestAcceptedResponse(job_id=job.job_id, status=JobStatus.PENDING)


@router.get("/{job_id}", response_model=IngestJobStatusResponse)
async def get_ingestion_status(job_id: str) -> IngestJobStatusResponse:
    job = get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Unknown job_id")
    return IngestJobStatusResponse(
        job_id=job.job_id,
        status=job.status,
        document_id=job.document_id,
        version_id=job.version_id,
        error=job.error,
    )
