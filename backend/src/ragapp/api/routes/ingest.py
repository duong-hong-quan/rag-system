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
    job_id: str, session, filename: str, file_bytes: bytes, access_tag: str
) -> None:
    mark_running(job_id)
    try:
        pipeline = IngestionPipeline(session, FixedWindowChunker(), get_embedder())
        document = await pipeline.ingest(filename, file_bytes, access_tag)
        mark_done(job_id, str(document.id))
    except Exception as exc:  # noqa: BLE001 - surfaced via job status, not a 500
        mark_failed(job_id, str(exc))


@router.post("", response_model=IngestAcceptedResponse, status_code=202)
async def ingest_document(
    background_tasks: BackgroundTasks,
    session: DbSession,
    file: UploadFile,
    access_tag: str = Form(...),
) -> IngestAcceptedResponse:
    file_bytes = await file.read()
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    job = create_job()
    background_tasks.add_task(
        _run_ingestion, job.job_id, session, file.filename, file_bytes, access_tag
    )
    return IngestAcceptedResponse(job_id=job.job_id, status=JobStatus.PENDING)


@router.get("/{job_id}", response_model=IngestJobStatusResponse)
async def get_ingestion_status(job_id: str) -> IngestJobStatusResponse:
    job = get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Unknown job_id")
    return IngestJobStatusResponse(
        job_id=job.job_id, status=job.status, document_id=job.document_id, error=job.error
    )
