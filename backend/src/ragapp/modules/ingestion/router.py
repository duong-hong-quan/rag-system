import asyncio
import mimetypes
import urllib.parse
import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Form, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse

from ragapp.api.deps import DbSession
from ragapp.core.config import get_settings
from ragapp.core.db import session_scope
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.modules.ingestion.chunking.fixed_window import FixedWindowChunker
from ragapp.modules.ingestion.jobs import (
    JobStatus,
    create_job,
    get_job,
    mark_done,
    mark_failed,
    mark_running,
)
from ragapp.modules.ingestion.pipeline import IngestionPipeline
from ragapp.modules.ingestion.repository import DocumentRepository, DocumentVersionRepository
from ragapp.modules.ingestion.schemas import (
    DocumentVersionOut,
    FileDisposition,
    FileUrlOut,
    IngestAcceptedResponse,
    IngestJobStatusResponse,
)
from ragapp.storage.s3_storage import get_storage

router = APIRouter()

# --- Documents Endpoints ---
documents_router = APIRouter(prefix="/documents", tags=["documents"])


@documents_router.get("/{document_id}/versions", response_model=list[DocumentVersionOut])
async def list_versions(document_id: uuid.UUID, session: DbSession) -> list[DocumentVersionOut]:
    """Version history of one document, newest first."""
    if await DocumentRepository(session).get(document_id) is None:
        raise HTTPException(status_code=404, detail="Unknown document_id")

    versions = await DocumentVersionRepository(session).list_by_document(document_id)
    return [
        DocumentVersionOut(
            id=str(v.id),
            version_number=v.version_number,
            access_tag=v.access_tag,
            original_filename=v.original_filename,
            source_format=v.source_format,
            size_bytes=v.size_bytes,
            created_at=v.created_at,
        )
        for v in versions
    ]


@documents_router.get("/{document_id}/versions/{version_id}/file")
async def download_version_file(
    document_id: uuid.UUID,
    version_id: uuid.UUID,
    session: DbSession,
    disposition: Annotated[FileDisposition, Query()] = "attachment",
) -> StreamingResponse:
    """Streams original file directly from storage through the API gateway.
    This guarantees 100% reliability regardless of host IP, localhost vs domain, or SSL."""
    version = await DocumentVersionRepository(session).get(version_id)
    if version is None or version.document_id != document_id:
        raise HTTPException(status_code=404, detail="Unknown document_id/version_id")

    storage = get_storage()
    try:
        body, content_type = await asyncio.to_thread(storage.get_object, version.storage_key)
    except Exception as exc:
        raise HTTPException(status_code=404, detail=f"File not found in storage: {exc}") from exc

    if not content_type:
        guessed, _ = mimetypes.guess_type(version.original_filename)
        content_type = guessed or "application/octet-stream"

    quoted_filename = urllib.parse.quote(version.original_filename)
    headers = {
        "Content-Disposition": f'{disposition}; filename="{version.original_filename}"; filename*=UTF-8\'\'{quoted_filename}',
    }

    return StreamingResponse(
        body.iter_chunks(chunk_size=65536),
        media_type=content_type,
        headers=headers,
    )


@documents_router.get("/{document_id}/versions/{version_id}/url", response_model=FileUrlOut)
async def get_version_file_url(
    document_id: uuid.UUID,
    version_id: uuid.UUID,
    session: DbSession,
    disposition: Annotated[FileDisposition, Query()] = "attachment",
) -> FileUrlOut:
    """Presigned URL or direct gateway URL for viewing (`inline`) or downloading (`attachment`) one
    version's original file."""
    version = await DocumentVersionRepository(session).get(version_id)
    if version is None or version.document_id != document_id:
        raise HTTPException(status_code=404, detail="Unknown document_id/version_id")

    settings = get_settings()
    public_url = (settings.s3_public_endpoint_url or "").strip().rstrip("/")

    # If S3 public endpoint is configured with a real external domain/bucket, generate presigned URL.
    # If not configured, or pointing to localhost/127.0.0.1, use API gateway streaming URL
    # so client browsers are never redirected to localhost:3002 on remote connections.
    if public_url and "localhost" not in public_url and "127.0.0.1" not in public_url:
        url = get_storage().presigned_url(
            version.storage_key,
            version.original_filename,
            disposition=disposition,
            expires_in=settings.s3_presigned_url_expires_seconds,
        )
    else:
        url = f"/api/documents/{document_id}/versions/{version_id}/file?disposition={disposition}"

    return FileUrlOut(url=url, expires_in_seconds=settings.s3_presigned_url_expires_seconds)


@documents_router.delete("/{document_id}")
async def delete_document(
    document_id: uuid.UUID,
    session: DbSession,
) -> dict[str, str]:
    """Permanently deletes a document, all its versions, chunks, and S3 files."""
    doc_repo = DocumentRepository(session)
    doc = await doc_repo.get_with_versions(document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found")

    storage = get_storage()
    # Delete all physical files from S3
    for v in doc.versions:
        if v.storage_key:
            storage.delete_object(v.storage_key)

    await doc_repo.delete(document_id)
    await session.commit()
    return {"status": "success", "message": f"Document {document_id} deleted successfully"}


@documents_router.delete("/{document_id}/versions/{version_id}")
async def delete_document_version(
    document_id: uuid.UUID,
    version_id: uuid.UUID,
    session: DbSession,
) -> dict[str, str]:
    """Deletes a specific version of a document. If it was the only version, deletes document."""
    version_repo = DocumentVersionRepository(session)
    version = await version_repo.get(version_id)
    if version is None or version.document_id != document_id:
        raise HTTPException(status_code=404, detail="Document version not found")

    storage = get_storage()
    if version.storage_key:
        storage.delete_object(version.storage_key)

    # Check remaining versions
    all_versions = await version_repo.list_by_document(document_id)
    if len(all_versions) <= 1:
        # Delete entire document
        doc_repo = DocumentRepository(session)
        await doc_repo.delete(document_id)
    else:
        await version_repo.delete(version_id)

    await session.commit()
    return {"status": "success", "message": f"Version {version_id} deleted successfully"}



# --- Ingest Endpoints ---
ingest_router = APIRouter(prefix="/ingest", tags=["ingest"])


async def _run_ingestion(
    job_id: str,
    project_id: uuid.UUID,
    filename: str,
    file_bytes: bytes,
    access_tag: str,
    document_id: uuid.UUID | None,
) -> None:
    mark_running(job_id)
    try:
        async with session_scope() as session:
            pipeline = IngestionPipeline(session, FixedWindowChunker(), get_embedder())
            version = await pipeline.ingest(project_id, filename, file_bytes, access_tag, document_id)
            mark_done(job_id, str(version.document_id), str(version.id))
    except Exception as exc:
        mark_failed(job_id, str(exc))


@ingest_router.post("", response_model=IngestAcceptedResponse, status_code=202)
async def ingest_document(
    background_tasks: BackgroundTasks,
    file: UploadFile,
    project_id: Annotated[uuid.UUID, Form()],
    access_tag: Annotated[str, Form()],
    document_id: Annotated[uuid.UUID | None, Form()] = None,
) -> IngestAcceptedResponse:
    file_bytes = await file.read()
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    job = create_job()
    background_tasks.add_task(
        _run_ingestion,
        job.job_id,
        project_id,
        file.filename,
        file_bytes,
        access_tag,
        document_id,
    )
    return IngestAcceptedResponse(job_id=job.job_id, status=JobStatus.PENDING)


@ingest_router.get("/{job_id}", response_model=IngestJobStatusResponse)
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


router.include_router(documents_router)
router.include_router(ingest_router)
