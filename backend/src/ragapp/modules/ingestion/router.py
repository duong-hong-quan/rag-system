import asyncio
import mimetypes
import urllib.parse
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, Form, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse

from ragapp.api.deps import DbSession
from ragapp.core.config import get_settings
from ragapp.core.db import session_scope
from ragapp.core.rbac import (
    ADMIN_ROLES,
    EDITOR_ROLES,
    can_read_tags,
    check_project_membership,
    is_global_admin,
    readable_tags,
)
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.auth.security import get_current_user
from ragapp.modules.citations.sheet_grid import SheetGridOut, build_sheet_grid, workbook_cache
from ragapp.modules.identity_project.repository import ProjectMemberRepository
from ragapp.modules.ingestion.chunking.fixed_window import FixedWindowChunker
from ragapp.modules.ingestion.converters.excel_to_pdf import convert_xlsx_to_pdf
from ragapp.modules.ingestion.jobs import (
    JobCancelledError,
    JobStage,
    JobStatus,
    cancel_job,
    create_job,
    get_job,
    is_job_cancelled,
    list_jobs,
    mark_done,
    mark_failed,
    mark_running,
    update_job_progress,
)
from ragapp.modules.ingestion.pipeline import IngestionPipeline
from ragapp.modules.ingestion.repository import DocumentRepository, DocumentVersionRepository
from ragapp.modules.ingestion.schemas import (
    DocumentVersionOut,
    FileDisposition,
    FileUrlOut,
    IngestAcceptedResponse,
    IngestJobListResponse,
    IngestJobStatusResponse,
)
from ragapp.modules.query_pipeline.cache import invalidate_project_query_cache
from ragapp.storage.s3_storage import get_storage


def _content_disposition(disposition: str, filename: str) -> str:
    """Build a Content-Disposition value that is latin-1 safe (HTTP headers) for any filename.

    The plain `filename` is an ASCII fallback; the real (possibly Vietnamese/Japanese) name
    travels in the RFC 5987 `filename*` parameter."""
    ascii_name = filename.encode("ascii", "ignore").decode("ascii").replace('"', "").strip()
    ascii_name = ascii_name or "download"
    quoted = urllib.parse.quote(filename)
    return f"{disposition}; filename=\"{ascii_name}\"; filename*=UTF-8''{quoted}"


router = APIRouter()

_DOWNLOAD_ROLES = ADMIN_ROLES | {"Reviewer", "Member", "Developer"}


async def _require_document_read(
    doc: Any,
    user: UserProfile,
    session: Any,
    allowed_roles: set[str] | None = None,
    tags: tuple[str, ...] = (),
) -> set[str] | None:
    """Only members of the owning project (or global admins) may read a document, and only
    the access tags their membership grants. Returns the readable tags (None = all)."""
    if doc is None or doc.project_id is None:
        if not is_global_admin(user):
            raise HTTPException(status_code=404, detail="Document not found")
        return None
    member = await check_project_membership(
        project_id=doc.project_id,
        user=user,
        session=session,
        allowed_roles=allowed_roles,
        action="document:read",
    )
    allowed = readable_tags(member)
    if not can_read_tags(allowed, tags):
        raise HTTPException(status_code=403, detail="Not allowed to read documents with this tag")
    return allowed


async def _require_job_access(
    project_id: str,
    user: UserProfile,
    allowed_roles: set[str] | None = None,
) -> None:
    """Ingestion jobs are visible to members of the project they belong to."""
    if is_global_admin(user):
        return
    try:
        project_uuid = uuid.UUID(project_id)
    except ValueError:
        raise HTTPException(status_code=403, detail="Not allowed to access this job") from None
    async with session_scope() as session:
        await check_project_membership(
            project_id=project_uuid,
            user=user,
            session=session,
            allowed_roles=allowed_roles,
        )

# --- Documents Endpoints ---
documents_router = APIRouter(prefix="/documents", tags=["documents"])


@documents_router.get("/{document_id}/versions", response_model=list[DocumentVersionOut])
async def list_versions(
    document_id: uuid.UUID, session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> list[DocumentVersionOut]:
    """Version history of one document, newest first."""
    doc = await DocumentRepository(session).get(document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Unknown document_id")
    allowed = await _require_document_read(doc, current_user, session)

    versions = [
        v
        for v in await DocumentVersionRepository(session).list_by_document(document_id)
        if can_read_tags(allowed, [v.access_tag])
    ]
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
    target_format: Annotated[str | None, Query(alias="format")] = None,
    current_user: UserProfile = Depends(get_current_user),
) -> StreamingResponse:
    """Streams original file or converted PDF directly from storage through the API gateway.
    This guarantees 100% reliability regardless of host IP, localhost vs domain, or SSL."""
    version = await DocumentVersionRepository(session).get(version_id)
    if version is None or version.document_id != document_id:
        raise HTTPException(status_code=404, detail="Unknown document_id/version_id")

    doc = await DocumentRepository(session).get(document_id)
    await _require_document_read(
        doc, current_user, session, _DOWNLOAD_ROLES, tags=(version.access_tag,)
    )

    storage = get_storage()

    # Serve converted PDF for xlsx when format=pdf is requested
    if target_format == "pdf" and version.source_format == "xlsx":
        pdf_key = f"{version.storage_key}.pdf"
        try:
            body, _ = await asyncio.to_thread(storage.get_object, pdf_key)
        except Exception:
            # Not yet converted/cached, convert on the fly and save to MinIO
            orig_body, _ = await asyncio.to_thread(storage.get_object, version.storage_key)
            xlsx_bytes = bytes(orig_body.read())
            pdf_bytes = await asyncio.to_thread(convert_xlsx_to_pdf, xlsx_bytes)
            await asyncio.to_thread(storage.upload, pdf_key, pdf_bytes, "application/pdf")
            body, _ = await asyncio.to_thread(storage.get_object, pdf_key)

        base_name = version.original_filename.rsplit(".", 1)[0]
        pdf_filename = f"{base_name}.pdf"
        headers = {
            "Content-Disposition": _content_disposition(disposition, pdf_filename),
            "Cache-Control": "private, max-age=86400, immutable",
            "ETag": f'"{version.content_hash}"',
        }
        return StreamingResponse(
            body.iter_chunks(chunk_size=65536),
            media_type="application/pdf",
            headers=headers,
        )

    try:
        body, content_type = await asyncio.to_thread(storage.get_object, version.storage_key)
    except Exception as exc:
        raise HTTPException(status_code=404, detail=f"File not found in storage: {exc}") from exc

    if not content_type:
        guessed, _ = mimetypes.guess_type(version.original_filename)
        content_type = guessed or "application/octet-stream"

    headers = {
        "Content-Disposition": _content_disposition(disposition, version.original_filename),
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
    target_format: Annotated[str | None, Query(alias="format")] = None,
    current_user: UserProfile = Depends(get_current_user),
) -> FileUrlOut:
    """Presigned URL or direct gateway URL for viewing (`inline`) or downloading (`attachment`) one
    version's original file or converted PDF."""
    version = await DocumentVersionRepository(session).get(version_id)
    if version is None or version.document_id != document_id:
        raise HTTPException(status_code=404, detail="Unknown document_id/version_id")

    doc = await DocumentRepository(session).get(document_id)
    await _require_document_read(
        doc, current_user, session, _DOWNLOAD_ROLES, tags=(version.access_tag,)
    )

    settings = get_settings()
    public_url = (settings.s3_public_endpoint_url or "").strip().rstrip("/")
    format_param = f"&format={target_format}" if target_format else ""

    # If S3 public endpoint is configured with a real external domain/bucket, generate presigned URL.
    # If not configured, or pointing to localhost/127.0.0.1, use API gateway streaming URL
    # so client browsers are never redirected to localhost:3002 on remote connections.
    if (
        public_url
        and "localhost" not in public_url
        and "127.0.0.1" not in public_url
        and target_format != "pdf"
    ):
        url = get_storage().presigned_url(
            version.storage_key,
            version.original_filename,
            disposition=disposition,
            expires_in=settings.s3_presigned_url_expires_seconds,
        )
    else:
        url = f"/api/documents/{document_id}/versions/{version_id}/file?disposition={disposition}{format_param}"

    return FileUrlOut(url=url, expires_in_seconds=settings.s3_presigned_url_expires_seconds)


@documents_router.get("/{document_id}/media/{media_name}")
async def get_document_media(
    document_id: uuid.UUID,
    media_name: str,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> StreamingResponse:
    """Streams extracted media/images associated with a document directly from storage."""
    doc = await DocumentRepository(session).get(document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found")
    versions = await DocumentVersionRepository(session).list_by_document(document_id)
    await _require_document_read(
        doc, current_user, session, tags=tuple(v.access_tag for v in versions)
    )

    storage_key = f"{doc.project_id}/{doc.id}/media/{media_name}"
    storage = get_storage()
    try:
        body, content_type = await asyncio.to_thread(storage.get_object, storage_key)
    except Exception as exc:
        raise HTTPException(status_code=404, detail=f"Media not found: {exc}") from exc

    if not content_type:
        guessed, _ = mimetypes.guess_type(media_name)
        content_type = guessed or "image/png"

    headers = {
        "Cache-Control": "private, max-age=86400",
        "Content-Disposition": _content_disposition("inline", media_name),
    }

    return StreamingResponse(
        body.iter_chunks(chunk_size=65536),
        media_type=content_type,
        headers=headers,
    )


@documents_router.get(
    "/{document_id}/versions/{version_id}/sheet-grid", response_model=SheetGridOut
)
async def get_sheet_grid(
    document_id: uuid.UUID,
    version_id: uuid.UUID,
    session: DbSession,
    sheet: Annotated[str, Query(min_length=1, max_length=255)],
    range: Annotated[str | None, Query(max_length=32)] = None,  # noqa: A002
    header_range: Annotated[str | None, Query(max_length=32)] = None,
    padding: Annotated[int, Query(ge=0, le=20)] = 3,
    current_user: UserProfile = Depends(get_current_user),
) -> SheetGridOut:
    """Window of the original worksheet around a cited cell range (citation preview)."""
    version = await DocumentVersionRepository(session).get(version_id)
    if version is None or version.document_id != document_id:
        raise HTTPException(status_code=404, detail="Unknown document_id/version_id")
    doc = await DocumentRepository(session).get(document_id)
    await _require_document_read(doc, current_user, session, tags=(version.access_tag,))
    if version.source_format != "xlsx":
        raise HTTPException(status_code=415, detail="Sheet preview is only available for xlsx")

    def _load() -> bytes:
        body, _ = get_storage().get_object(version.storage_key)
        return bytes(body.read())

    try:
        wb = await asyncio.to_thread(workbook_cache.get, str(version.id), _load)
    except Exception as exc:
        raise HTTPException(status_code=404, detail=f"File not found in storage: {exc}") from exc
    try:
        return await asyncio.to_thread(build_sheet_grid, wb, sheet, range, padding, header_range)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"Unknown sheet: {sheet}") from exc


@documents_router.delete("/{document_id}")
async def delete_document(
    document_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> dict[str, str]:
    """Permanently deletes a document, all its versions, chunks, and S3 files."""
    doc_repo = DocumentRepository(session)
    doc = await doc_repo.get_with_versions(document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found")

    await check_project_membership(
        project_id=doc.project_id,
        user=current_user,
        session=session,
        allowed_roles=ADMIN_ROLES,
        action="document:delete",
    )

    storage = get_storage()
    # Delete all physical files from S3
    for v in doc.versions:
        if v.storage_key:
            storage.delete_object(v.storage_key)

    await doc_repo.delete(document_id)
    await session.commit()
    invalidate_project_query_cache(doc.project_id)
    return {"status": "success", "message": f"Document {document_id} deleted successfully"}


@documents_router.delete("/{document_id}/versions/{version_id}")
async def delete_document_version(
    document_id: uuid.UUID,
    version_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> dict[str, str]:
    """Deletes a specific version of a document. If it was the only version, deletes document."""
    version_repo = DocumentVersionRepository(session)
    version = await version_repo.get(version_id)
    if version is None or version.document_id != document_id:
        raise HTTPException(status_code=404, detail="Document version not found")

    doc_repo = DocumentRepository(session)
    doc = await doc_repo.get(document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found")

    await check_project_membership(
        project_id=doc.project_id,
        user=current_user,
        session=session,
        allowed_roles=ADMIN_ROLES,
        action="document:delete",
    )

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
    invalidate_project_query_cache(doc.project_id)
    return {"status": "success", "message": f"Version {version_id} deleted successfully"}


async def _run_reindex_job(job_id: str, document_id: uuid.UUID) -> None:
    if is_job_cancelled(job_id):
        return
    mark_running(job_id, "Bắt đầu nạp lại dữ liệu chuẩn từ MinIO S3...")

    def on_progress(
        pct: int,
        stage: JobStage | str,
        msg: str,
        chunks_done: int = 0,
        total_chunks: int = 0,
    ) -> None:
        if is_job_cancelled(job_id):
            raise JobCancelledError("Reindex job cancelled by user")
        update_job_progress(
            job_id=job_id,
            progress=pct,
            stage=stage,
            message=msg,
            chunks_processed=chunks_done,
            total_chunks=total_chunks,
        )

    try:
        async with session_scope() as session:
            pipeline = IngestionPipeline(session, FixedWindowChunker(), get_embedder())
            total = await pipeline.reindex_document(document_id, progress_callback=on_progress)
            mark_done(job_id, str(document_id), None)
            update_job_progress(
                job_id=job_id,
                progress=100,
                stage=JobStage.COMPLETED,
                message=f"Đã nạp lại thành công {total} đoạn vector chuẩn từ MinIO!",
                chunks_processed=total,
                total_chunks=total,
            )
    except JobCancelledError:
        return
    except Exception as exc:
        mark_failed(job_id, f"Lỗi nạp lại dữ liệu từ MinIO: {exc}")


@documents_router.post(
    "/{document_id}/reindex",
    response_model=IngestAcceptedResponse,
    status_code=202,
)
async def reindex_document_endpoint(
    document_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> IngestAcceptedResponse:
    """Reindexes all versions of a document by pulling original bytes from MinIO/S3."""
    doc_repo = DocumentRepository(session)
    doc = await doc_repo.get_with_versions(document_id)
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found")

    await check_project_membership(
        project_id=doc.project_id,
        user=current_user,
        session=session,
        allowed_roles=EDITOR_ROLES,
        action="document:reindex",
    )

    job = create_job()
    job.filename = doc.title
    job.project_id = str(doc.project_id)
    job.document_id = str(doc.id)

    background_tasks.add_task(
        _run_reindex_job,
        job.job_id,
        doc.id,
    )
    return IngestAcceptedResponse(job_id=job.job_id, status=JobStatus.PENDING)


@documents_router.post(
    "/reindex-all",
    response_model=list[IngestAcceptedResponse],
    status_code=202,
)
async def reindex_all_documents_endpoint(
    background_tasks: BackgroundTasks,
    session: DbSession,
    project_id: uuid.UUID | None = Query(default=None),
    current_user: UserProfile = Depends(get_current_user),
) -> list[IngestAcceptedResponse]:
    """Reindexes all documents in a project (or all documents across the system) from MinIO."""
    if project_id is not None:
        await check_project_membership(
            project_id=project_id,
            user=current_user,
            session=session,
            allowed_roles=EDITOR_ROLES,
            action="document:reindex",
        )
    else:
        if not is_global_admin(current_user):
            raise HTTPException(
                status_code=403,
                detail="Chỉ Quản trị viên hệ thống mới có quyền Reindex toàn bộ dự án trong hệ thống",
            )

    doc_repo = DocumentRepository(session)
    if project_id is not None:
        docs = await doc_repo.list_by_project(project_id)
    else:
        docs = await doc_repo.list_all()

    responses: list[IngestAcceptedResponse] = []
    for doc in docs:
        job = create_job()
        job.filename = doc.title
        job.project_id = str(doc.project_id)
        job.document_id = str(doc.id)
        background_tasks.add_task(_run_reindex_job, job.job_id, doc.id)
        responses.append(IngestAcceptedResponse(job_id=job.job_id, status=JobStatus.PENDING))

    return responses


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
    if is_job_cancelled(job_id):
        return
    mark_running(job_id, f"Bắt đầu xử lý tài liệu '{filename}'...")

    def on_progress(
        pct: int,
        stage: JobStage | str,
        msg: str,
        chunks_done: int = 0,
        total_chunks: int = 0,
    ) -> None:
        if is_job_cancelled(job_id):
            raise JobCancelledError("Ingestion job cancelled by user")
        update_job_progress(
            job_id=job_id,
            progress=pct,
            stage=stage,
            message=msg,
            chunks_processed=chunks_done,
            total_chunks=total_chunks,
        )

    try:
        async with session_scope() as session:
            pipeline = IngestionPipeline(session, FixedWindowChunker(), get_embedder())
            version = await pipeline.ingest(
                project_id=project_id,
                filename=filename,
                file_bytes=file_bytes,
                access_tag=access_tag,
                document_id=document_id,
                progress_callback=on_progress,
            )
            if is_job_cancelled(job_id):
                raise JobCancelledError("Ingestion job cancelled before completion")
            current_job = get_job(job_id)
            total_chunks = current_job.total_chunks if current_job else 0
            mark_done(
                job_id=job_id,
                document_id=str(version.document_id),
                version_id=str(version.id),
                total_chunks=total_chunks,
                message=f"Hoàn tất đánh chỉ mục '{filename}'!",
            )
    except JobCancelledError:
        return
    except Exception as exc:
        mark_failed(job_id, str(exc))


@ingest_router.post("", response_model=IngestAcceptedResponse, status_code=202)
async def ingest_document(
    background_tasks: BackgroundTasks,
    file: UploadFile,
    project_id: Annotated[uuid.UUID, Form()],
    access_tag: Annotated[str, Form()],
    document_id: Annotated[uuid.UUID | None, Form()] = None,
    current_user: UserProfile = Depends(get_current_user),
) -> IngestAcceptedResponse:
    async with session_scope() as session:
        await check_project_membership(
            project_id=project_id,
            user=current_user,
            session=session,
            allowed_roles=EDITOR_ROLES,
            action="document:create",
        )

    file_bytes = await file.read()
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    from ragapp.modules.ingestion.parsers.registry import detect_format

    try:
        detect_format(file.filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if len(file_bytes) == 0:
        raise HTTPException(
            status_code=400,
            detail="Tập tin tải lên rỗng (0 byte), không có nội dung để trích xuất.",
        )

    # Protection against decompression bombs: enforce a 50MB payload limit
    if len(file_bytes) > 50 * 1024 * 1024:
        raise HTTPException(
            status_code=413, detail="Tập tin tải lên vượt quá dung lượng tối đa cho phép (50MB)"
        )

    job = create_job(project_id=str(project_id), filename=file.filename)
    background_tasks.add_task(
        _run_ingestion,
        job.job_id,
        project_id,
        file.filename,
        file_bytes,
        access_tag,
        document_id,
    )
    return IngestAcceptedResponse(
        job_id=job.job_id,
        status=job.status,
        stage=job.stage,
        progress=job.progress,
        message=job.message,
        filename=job.filename,
        project_id=job.project_id,
    )


@ingest_router.get("/jobs", response_model=IngestJobListResponse)
async def list_ingestion_jobs(
    project_id: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    current_user: UserProfile = Depends(get_current_user),
) -> IngestJobListResponse:
    if project_id is not None:
        await _require_job_access(project_id, current_user)
    jobs = list_jobs(project_id=project_id, limit=limit)
    if project_id is None and not is_global_admin(current_user):
        async with session_scope() as session:
            allowed = await ProjectMemberRepository(session).list_project_ids_for_email(
                current_user.email.strip().lower()
            )
        allowed_ids = {str(i) for i in allowed}
        jobs = [j for j in jobs if j.project_id in allowed_ids]
    items = [
        IngestJobStatusResponse(
            job_id=j.job_id,
            status=j.status,
            stage=j.stage,
            progress=j.progress,
            message=j.message,
            filename=j.filename,
            project_id=j.project_id,
            total_chunks=j.total_chunks,
            chunks_processed=j.chunks_processed,
            document_id=j.document_id,
            version_id=j.version_id,
            error=j.error,
            created_at=j.created_at,
            updated_at=j.updated_at,
        )
        for j in jobs
    ]
    return IngestJobListResponse(jobs=items, total=len(items))


@ingest_router.get("/jobs/{job_id}", response_model=IngestJobStatusResponse)
async def get_ingestion_job_status(
    job_id: str,
    current_user: UserProfile = Depends(get_current_user),
) -> IngestJobStatusResponse:
    job = get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Unknown job_id")
    await _require_job_access(job.project_id, current_user)
    return IngestJobStatusResponse(
        job_id=job.job_id,
        status=job.status,
        stage=job.stage,
        progress=job.progress,
        message=job.message,
        filename=job.filename,
        project_id=job.project_id,
        total_chunks=job.total_chunks,
        chunks_processed=job.chunks_processed,
        document_id=job.document_id,
        version_id=job.version_id,
        error=job.error,
        created_at=job.created_at,
        updated_at=job.updated_at,
    )


@ingest_router.post("/jobs/{job_id}/cancel")
async def cancel_ingestion_job(
    job_id: str,
    current_user: UserProfile = Depends(get_current_user),
) -> dict[str, Any]:
    job = get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Unknown job_id")
    await _require_job_access(job.project_id, current_user, EDITOR_ROLES)
    cancelled = cancel_job(job_id)
    if not cancelled:
        raise HTTPException(
            status_code=400,
            detail="Tác vụ đã hoàn tất hoặc thất bại, không thể hủy bỏ.",
        )
    return {"status": "cancelled", "job_id": job_id}


@ingest_router.get("/{job_id}", response_model=IngestJobStatusResponse)
async def get_ingestion_status(
    job_id: str,
    current_user: UserProfile = Depends(get_current_user),
) -> IngestJobStatusResponse:
    """Backward compatibility endpoint for getting job status."""
    return await get_ingestion_job_status(job_id, current_user)


router.include_router(documents_router)
router.include_router(ingest_router)
