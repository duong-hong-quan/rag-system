import asyncio
import hashlib
import json
import mimetypes
import unicodedata
import uuid
from collections.abc import Callable
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.embedding.base import EmbeddingModel
from ragapp.modules.ingestion.chunking.base import Chunker, TextChunk
from ragapp.modules.ingestion.chunking.structure_aware import (
    StructureAwareChunker,
    attach_text_locators,
)
from ragapp.modules.ingestion.ir import Block
from ragapp.modules.ingestion.jobs import JobStage
from ragapp.modules.ingestion.metadata.access_tags import validate_access_tag
from ragapp.modules.ingestion.metadata.extractor import extract_metadata
from ragapp.modules.ingestion.models import Document, DocumentVersion
from ragapp.modules.ingestion.parsers.registry import detect_format, get_parser
from ragapp.modules.ingestion.repository import DocumentRepository, DocumentVersionRepository
from ragapp.modules.retrieval.models import Chunk
from ragapp.modules.retrieval.repository import ChunkRepository
from ragapp.storage.s3_storage import get_storage

ProgressCallback = Callable[[int, JobStage | str, str, int, int], Any]


def _guess_content_type(filename: str) -> str:
    content_type, _ = mimetypes.guess_type(filename)
    return content_type or "application/octet-stream"


def _resolve_placeholders(chunk: TextChunk, document_id: str) -> TextChunk:
    """Substitutes the logical document id into media URLs and NFC-normalises,
    in both the chunk text and its structured metadata."""
    text = unicodedata.normalize("NFC", chunk.text.replace("__DOCUMENT_ID__", document_id))
    meta_json = json.dumps(chunk.metadata, ensure_ascii=False).replace("__DOCUMENT_ID__", document_id)
    metadata = json.loads(unicodedata.normalize("NFC", meta_json))
    return TextChunk(index=chunk.index, text=text, metadata=metadata)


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

        text_chunks = self._build_chunks(parsed.text, parsed.blocks, source_format, str(document.id))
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
            pass

        if progress_callback:
            progress_callback(
                100,
                JobStage.COMPLETED,
                f"Hoàn tất đánh chỉ mục {total_chunks} đoạn!",
                total_chunks,
                total_chunks,
            )

        return version

