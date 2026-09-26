import asyncio
import mimetypes
import urllib.parse
import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse

from ragapp.api.deps import DbSession
from ragapp.api.schemas.document import DocumentVersionOut, FileDisposition, FileUrlOut
from ragapp.core.config import get_settings
from ragapp.persistence.repositories.document_repo import DocumentRepository
from ragapp.persistence.repositories.document_version_repo import DocumentVersionRepository
from ragapp.storage.s3_storage import get_storage

router = APIRouter(prefix="/documents", tags=["documents"])


@router.get("/{document_id}/versions", response_model=list[DocumentVersionOut])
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


@router.get("/{document_id}/versions/{version_id}/file")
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


@router.get("/{document_id}/versions/{version_id}/url", response_model=FileUrlOut)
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
