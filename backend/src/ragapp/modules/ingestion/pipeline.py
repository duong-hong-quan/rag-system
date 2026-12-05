import asyncio
import hashlib
import json
import logging
import mimetypes
import unicodedata
import uuid
from collections.abc import Callable
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.core.config import get_settings
from ragapp.embedding.base import EmbeddingModel
from ragapp.modules.ingestion.chunking.base import Chunker, TextChunk
from ragapp.modules.ingestion.chunking.structure_aware import (
    StructureAwareChunker,
    attach_text_locators,
)
from ragapp.modules.ingestion.converters.excel_to_pdf import convert_xlsx_to_pdf
from ragapp.modules.ingestion.ir import Block
from ragapp.modules.ingestion.jobs import JobStage
from ragapp.modules.ingestion.metadata.access_tags import validate_access_tag
from ragapp.modules.ingestion.metadata.extractor import extract_metadata
from ragapp.modules.ingestion.models import Document, DocumentVersion
from ragapp.modules.ingestion.parsers.base import ParsedDocument
from ragapp.modules.ingestion.parsers.registry import detect_format, get_parser
from ragapp.modules.ingestion.repository import DocumentRepository, DocumentVersionRepository
from ragapp.modules.query_pipeline.cache import invalidate_project_query_cache
from ragapp.modules.retrieval.models import Chunk
from ragapp.modules.retrieval.repository import ChunkRepository
from ragapp.storage.s3_storage import get_storage

logger = logging.getLogger(__name__)

ProgressCallback = Callable[[int, JobStage | str, str, int, int], Any]


def _parse_xlsx_for_index(xlsx_bytes: bytes, pdf_bytes: bytes) -> ParsedDocument:
    """Parse what gets indexed for an xlsx upload (see `Settings.xlsx_index_mode`)."""
    if get_settings().xlsx_index_mode == "pdf":
        return get_parser("pdf").parse(pdf_bytes)
    return get_parser("xlsx").parse(xlsx_bytes)


def _chunk_format(source_format: str) -> str:
    if source_format == "xlsx" and get_settings().xlsx_index_mode == "pdf":
        return "pdf"
    return source_format


def _guess_content_type(filename: str) -> str:
    content_type, _ = mimetypes.guess_type(filename)
    return content_type or "application/octet-stream"


def _sanitize_null_bytes(val: Any) -> Any:
    if isinstance(val, str):
        return val.replace("\x00", "")
    if isinstance(val, dict):
        return {_sanitize_null_bytes(k): _sanitize_null_bytes(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_sanitize_null_bytes(v) for v in val]
    return val


def _resolve_placeholders(chunk: TextChunk, document_id: str) -> TextChunk:
    """Substitutes the logical document id into media URLs and NFC-normalises,
    in both the chunk text and its structured metadata, stripping null bytes for PostgreSQL."""
    text = unicodedata.normalize("NFC", chunk.text.replace("__DOCUMENT_ID__", document_id)).replace("\x00", "")
    meta_json = (
        json.dumps(chunk.metadata, ensure_ascii=False)
        .replace("__DOCUMENT_ID__", document_id)
        .replace("\x00", "")
    )
    metadata = json.loads(unicodedata.normalize("NFC", meta_json))
    return TextChunk(index=chunk.index, text=text, metadata=_sanitize_null_bytes(metadata))


class IngestionPipeline:
    def __init__(self, session: AsyncSession, chunker: Chunker, embedder: EmbeddingModel) -> None:
        self._session = session
        self._chunker = chunker
        self._embedder = embedder
        self._documents = DocumentRepository(session)
        self._versions = DocumentVersionRepository(session)
        self._chunks = ChunkRepository(session)

    def _build_chunks(
        self, text: str, blocks: list[Block], source_format: str, document_id: str
    ) -> list[TextChunk]:
        """Structure-aware chunking when the parser produced IR blocks; otherwise
        the configured flat-text chunker plus page/section locators."""
        if blocks:
            raw_chunks = StructureAwareChunker().chunk_blocks(blocks)
        else:
            raw_chunks = attach_text_locators(self._chunker.chunk(text), source_format)
        return [_resolve_placeholders(c, document_id) for c in raw_chunks]

    async def ingest(
        self,
        project_id: uuid.UUID,
        filename: str,
        file_bytes: bytes,
        access_tag: str,
        document_id: uuid.UUID | None = None,
        progress_callback: ProgressCallback | None = None,
    ) -> DocumentVersion:
        access_tag = validate_access_tag(access_tag)
        content_hash = hashlib.sha256(file_bytes).hexdigest()

        if progress_callback:
            progress_callback(10, JobStage.PARSING, f"Kiểm tra tệp tin '{filename}'...", 0, 0)

        if document_id is not None:
            document = await self._documents.get(document_id)
            if document is None or document.project_id != project_id:
                raise ValueError(f"No document {document_id} in project {project_id}")
            existing = await self._versions.get_by_document_and_hash(document.id, content_hash)
            if existing is not None:
                if progress_callback:
                    progress_callback(
                        100,
                        JobStage.COMPLETED,
                        f"Tệp tin '{filename}' đã tồn tại phiên bản trùng khớp.",
                        0,
                        0,
                    )
                return existing
            version_number = await self._versions.next_version_number(document.id)
        else:
            document = await self._documents.add(Document(project_id=project_id, title=filename))
            version_number = 1

        if progress_callback:
            progress_callback(
                20, JobStage.PARSING, f"Đang trích xuất nội dung văn bản từ '{filename}'...", 0, 0
            )

        source_format = detect_format(filename)
        pdf_bytes: bytes | None = None
        if source_format == "xlsx":
            if progress_callback:
                progress_callback(
                    20,
                    JobStage.PARSING,
                    f"Đang chuẩn hóa bảng tính '{filename}' sang tài liệu PDF chuẩn...",
                    0,
                    0,
                )
            pdf_bytes = await asyncio.to_thread(convert_xlsx_to_pdf, file_bytes)
            parsed = await asyncio.to_thread(_parse_xlsx_for_index, file_bytes, pdf_bytes)
        else:
            parser = get_parser(source_format)
            parsed = await asyncio.to_thread(parser.parse, file_bytes)

        metadata = extract_metadata(parsed, fallback_title=filename)
        if metadata.title and metadata.title != filename and document.title == filename:
            document.title = metadata.title

        if progress_callback:
            progress_callback(35, JobStage.STORAGE, "Đang lưu trữ tệp lên kho MinIO S3...", 0, 0)

        storage_key = f"{project_id}/{document.id}/v{version_number}-{filename}"
        await asyncio.to_thread(
            get_storage().upload, storage_key, file_bytes, _guess_content_type(filename)
        )
        if pdf_bytes is not None:
            pdf_storage_key = f"{storage_key}.pdf"
            await asyncio.to_thread(
                get_storage().upload, pdf_storage_key, pdf_bytes, "application/pdf"
            )

        version = await self._versions.add(
            DocumentVersion(
                document_id=document.id,
                version_number=version_number,
                source_format=source_format,
                content_hash=content_hash,
                access_tag=access_tag,
                storage_key=storage_key,
                original_filename=filename,
                size_bytes=len(file_bytes),
                doc_metadata={"author": metadata.author, "version": metadata.version},
            )
        )

        # Upload any extracted media/images to storage
        if parsed.media_files:
            storage = get_storage()
            for media_name, media_bytes, media_type in parsed.media_files:
                media_key = f"{project_id}/{document.id}/media/{media_name}"
                await asyncio.to_thread(storage.upload, media_key, media_bytes, media_type)

        if progress_callback:
            progress_callback(
                50, JobStage.CHUNKING, "Đang phân đoạn ngữ nghĩa văn bản...", 0, 0
            )

        chunk_format = _chunk_format(source_format)
        text_chunks = self._build_chunks(parsed.text, parsed.blocks, chunk_format, str(document.id))
        total_chunks = len(text_chunks)

        if text_chunks:
            if progress_callback:
                progress_callback(
                    55,
                    JobStage.EMBEDDING,
                    f"Bắt đầu tạo embeddings cho {total_chunks} đoạn...",
                    0,
                    total_chunks,
                )

            batch_size = 32
            all_embeddings = []
            for i in range(0, total_chunks, batch_size):
                batch_texts = [c.text for c in text_chunks[i : i + batch_size]]
                batch_embeds = await asyncio.to_thread(
                    self._embedder.embed_documents, batch_texts
                )
                all_embeddings.extend(batch_embeds)
                done = len(all_embeddings)
                pct = 55 + int((done / total_chunks) * 30)
                if progress_callback:
                    progress_callback(
                        pct,
                        JobStage.EMBEDDING,
                        f"Đang sinh vector embeddings ({done}/{total_chunks} đoạn)...",
                        done,
                        total_chunks,
                    )

            if progress_callback:
                progress_callback(
                    88,
                    JobStage.INDEXING,
                    f"Đang lưu {total_chunks} đoạn vào cơ sở dữ liệu pgvector...",
                    total_chunks,
                    total_chunks,
                )

            await self._chunks.add_many(
                [
                    Chunk(
                        document_version_id=version.id,
                        chunk_index=text_chunk.index,
                        text=text_chunk.text,
                        access_tag=access_tag,
                        embedding=embedding,
                        chunk_metadata=text_chunk.metadata,
                    )
                    for text_chunk, embedding in zip(text_chunks, all_embeddings, strict=True)
                ]
            )

        await self._session.commit()
        invalidate_project_query_cache(project_id)

        if progress_callback:
            progress_callback(
                95, JobStage.INDEXING, "Gửi thông báo hệ thống...", total_chunks, total_chunks
            )

        try:
            from ragapp.modules.notifications.repository import send_notification

            await send_notification(
                session=self._session,
                title="Đánh chỉ mục tài liệu thành công",
                message=f"Tài liệu '{filename}' đã hoàn tất trích xuất và tạo {total_chunks} đoạn vector.",
                type="success",
                project_id=project_id,
                link="/ingest",
            )
            await self._session.commit()
        except Exception:
            logger.warning("Could not create the ingestion notification", exc_info=True)

        if progress_callback:
            progress_callback(
                100,
                JobStage.COMPLETED,
                f"Hoàn tất đánh chỉ mục {total_chunks} đoạn!",
                total_chunks,
                total_chunks,
            )

        return version

    async def reindex_version(
        self,
        version: DocumentVersion,
        progress_callback: ProgressCallback | None = None,
    ) -> int:
        """Pulls original file bytes from MinIO/S3 and re-parses, re-chunks,
        re-embeds, and atomically updates the vector store."""
        storage = get_storage()
        if progress_callback:
            progress_callback(
                10,
                JobStage.STORAGE,
                f"Đang tải tệp '{version.original_filename}' từ MinIO S3...",
                0,
                0,
            )

        try:
            body, _ = await asyncio.to_thread(storage.get_object, version.storage_key)
            file_bytes = await asyncio.to_thread(body.read)
        except Exception as exc:
            recovered_bytes = await self._try_recover_missing_version_file(version)
            if recovered_bytes is not None:
                file_bytes = recovered_bytes
            else:
                raise RuntimeError(
                    f"Không thể tải tệp từ MinIO S3 (key: '{version.storage_key}'): {exc}"
                ) from exc

        if progress_callback:
            progress_callback(
                25,
                JobStage.PARSING,
                f"Đang phân tích lại cấu trúc chuẩn cho '{version.original_filename}'...",
                0,
                0,
            )

        source_format = version.source_format or detect_format(version.original_filename)
        if source_format == "xlsx":
            if progress_callback:
                progress_callback(
                    25,
                    JobStage.PARSING,
                    f"Đang chuẩn hóa bảng tính '{version.original_filename}' sang định dạng PDF...",
                    0,
                    0,
                )
            pdf_bytes = await asyncio.to_thread(convert_xlsx_to_pdf, file_bytes)
            pdf_storage_key = f"{version.storage_key}.pdf"
            await asyncio.to_thread(
                storage.upload, pdf_storage_key, pdf_bytes, "application/pdf"
            )
            parsed = await asyncio.to_thread(_parse_xlsx_for_index, file_bytes, pdf_bytes)
            chunk_format = _chunk_format(source_format)
        else:
            parser = get_parser(source_format)
            parsed = await asyncio.to_thread(parser.parse, file_bytes)
            chunk_format = source_format

        # Upload any newly extracted media/images to storage
        if parsed.media_files:
            for media_name, media_bytes, media_type in parsed.media_files:
                media_key = f"media/{version.document_id}/{media_name}"
                await asyncio.to_thread(storage.upload, media_key, media_bytes, media_type)

        if progress_callback:
            progress_callback(
                45,
                JobStage.CHUNKING,
                "Đang phân đoạn ngữ nghĩa cấu trúc bảng và văn bản...",
                0,
                0,
            )

        text_chunks = self._build_chunks(
            parsed.text, parsed.blocks, chunk_format, str(version.document_id)
        )
        total_chunks = len(text_chunks)

        if total_chunks > 0:
            if progress_callback:
                progress_callback(
                    55,
                    JobStage.EMBEDDING,
                    f"Đang tạo vector embeddings mới cho {total_chunks} đoạn...",
                    0,
                    total_chunks,
                )

            batch_size = 32
            all_embeddings = []
            for i in range(0, total_chunks, batch_size):
                batch_texts = [c.text for c in text_chunks[i : i + batch_size]]
                batch_embeds = await asyncio.to_thread(
                    self._embedder.embed_documents, batch_texts
                )
                all_embeddings.extend(batch_embeds)
                done = len(all_embeddings)
                pct = 55 + int((done / total_chunks) * 30)
                if progress_callback:
                    progress_callback(
                        pct,
                        JobStage.EMBEDDING,
                        f"Đang sinh vector embeddings ({done}/{total_chunks} đoạn)...",
                        done,
                        total_chunks,
                    )

            if progress_callback:
                progress_callback(
                    88,
                    JobStage.INDEXING,
                    f"Xóa vector cũ và lưu {total_chunks} đoạn vector mới vào pgvector...",
                    total_chunks,
                    total_chunks,
                )

            # 1. Delete all old chunks for this document version
            await self._chunks.delete_by_version(version.id)

            # 2. Add new clean chunks
            await self._chunks.add_many(
                [
                    Chunk(
                        document_version_id=version.id,
                        chunk_index=text_chunk.index,
                        text=text_chunk.text,
                        access_tag=version.access_tag,
                        embedding=embedding,
                        chunk_metadata=text_chunk.metadata,
                    )
                    for text_chunk, embedding in zip(text_chunks, all_embeddings, strict=True)
                ]
            )
        else:
            await self._chunks.delete_by_version(version.id)

        await self._session.commit()
        doc_record = await self._documents.get(version.document_id)
        invalidate_project_query_cache(doc_record.project_id if doc_record else None)

        if progress_callback:
            progress_callback(
                100,
                JobStage.COMPLETED,
                f"Đã nạp lại thành công {total_chunks} đoạn vector chuẩn từ MinIO!",
                total_chunks,
                total_chunks,
            )

        return total_chunks

    async def reindex_document(
        self,
        document_id: uuid.UUID,
        progress_callback: ProgressCallback | None = None,
    ) -> int:
        """Reindexes all versions of a document from MinIO."""
        doc = await self._documents.get_with_versions(document_id)
        if doc is None:
            raise ValueError(f"Document {document_id} not found")

        total = 0
        for version in doc.versions:
            total += await self.reindex_version(version, progress_callback=progress_callback)
        return total

    async def _try_recover_missing_version_file(
        self, version: DocumentVersion
    ) -> bytes | None:
        """Attempts to recover missing file bytes from upstream integrations (e.g. OpenProject)."""
        try:
            from sqlalchemy import select

            from ragapp.modules.openproject_sync.formatter import (
                format_project_summary_to_markdown,
                format_work_package_to_markdown,
            )
            from ragapp.modules.openproject_sync.models import (
                OpenProjectConfig,
                OpenProjectSyncRecord,
            )
            from ragapp.modules.openproject_sync.openproject_client import OpenProjectClient

            doc = await self._documents.get(version.document_id)
            if not doc:
                return None

            # Case 1: Individual OpenProject Ticket
            stmt = select(OpenProjectSyncRecord).where(
                OpenProjectSyncRecord.document_id == version.document_id
            )
            res = await self._session.execute(stmt)
            record = res.scalar_one_or_none()

            cfg_stmt = select(OpenProjectConfig).where(
                OpenProjectConfig.project_id == doc.project_id,
                OpenProjectConfig.is_active.is_(True),
            )
            cfg_res = await self._session.execute(cfg_stmt)
            config = cfg_res.scalar_one_or_none()
            if not config:
                return None

            client = OpenProjectClient(config.base_url, config.api_key)

            if record and record.work_package_id > 0:
                wp = await client.fetch_single_work_package(record.work_package_id)
                if not wp:
                    all_wps = await client.fetch_work_packages(config.openproject_project_identifier)
                    for item in all_wps:
                        if item.get("id") == record.work_package_id:
                            wp = item
                            break
                if not wp:
                    return None

                comments = wp.get("comments") or []
                if wp.get("markdown_content"):
                    markdown_content = wp["markdown_content"]
                else:
                    markdown_content = format_work_package_to_markdown(wp, comments)

                recovered_bytes = markdown_content.encode("utf-8")
                storage = get_storage()
                await asyncio.to_thread(
                    storage.upload, version.storage_key, recovered_bytes, "text/markdown"
                )
                return recovered_bytes

            # Case 2: Master Project Summary
            if (
                version.original_filename.startswith("openproject_project_summary_")
                or (record and record.work_package_id == 0)
            ):
                all_wps = await client.fetch_work_packages(config.openproject_project_identifier)
                if not all_wps:
                    return None

                summary_md = format_project_summary_to_markdown(
                    all_wps, config.openproject_project_identifier
                )
                recovered_bytes = summary_md.encode("utf-8")
                storage = get_storage()
                await asyncio.to_thread(
                    storage.upload, version.storage_key, recovered_bytes, "text/markdown"
                )
                return recovered_bytes

        except Exception:
            return None

        return None

