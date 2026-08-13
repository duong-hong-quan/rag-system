import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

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


@router.get("/{document_id}/versions/{version_id}/url", response_model=FileUrlOut)
async def get_version_file_url(
    document_id: uuid.UUID,
    version_id: uuid.UUID,
    session: DbSession,
    disposition: Annotated[FileDisposition, Query()] = "attachment",
) -> FileUrlOut:
    """Presigned URL for viewing (`inline`) or downloading (`attachment`) one
    version's original file. The browser fetches bytes directly from
    S3/MinIO — this endpoint only vouches that the version exists."""
    version = await DocumentVersionRepository(session).get(version_id)
    if version is None or version.document_id != document_id:
        raise HTTPException(status_code=404, detail="Unknown document_id/version_id")

    settings = get_settings()
    url = get_storage().presigned_url(
        version.storage_key,
        version.original_filename,
        disposition=disposition,
        expires_in=settings.s3_presigned_url_expires_seconds,
    )
    return FileUrlOut(url=url, expires_in_seconds=settings.s3_presigned_url_expires_seconds)
