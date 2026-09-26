import asyncio
import hashlib
import mimetypes
import unicodedata
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.embedding.base import EmbeddingModel
from ragapp.modules.ingestion.chunking.base import Chunker
from ragapp.modules.ingestion.metadata.access_tags import validate_access_tag
from ragapp.modules.ingestion.metadata.extractor import extract_metadata
from ragapp.modules.ingestion.models import Document, DocumentVersion
from ragapp.modules.ingestion.parsers.registry import detect_format, get_parser
from ragapp.modules.ingestion.repository import DocumentRepository, DocumentVersionRepository
from ragapp.modules.retrieval.models import Chunk
from ragapp.modules.retrieval.repository import ChunkRepository
from ragapp.storage.s3_storage import get_storage


def _guess_content_type(filename: str) -> str:
    content_type, _ = mimetypes.guess_type(filename)
    return content_type or "application/octet-stream"


class IngestionPipeline:
    def __init__(self, session: AsyncSession, chunker: Chunker, embedder: EmbeddingModel) -> None:
        self._session = session
        self._chunker = chunker
        self._embedder = embedder
        self._documents = DocumentRepository(session)
        self._versions = DocumentVersionRepository(session)
        self._chunks = ChunkRepository(session)

    async def ingest(
        self,
        project_id: uuid.UUID,
        filename: str,
        file_bytes: bytes,
        access_tag: str,
        document_id: uuid.UUID | None = None,
    ) -> DocumentVersion:
        access_tag = validate_access_tag(access_tag)
        content_hash = hashlib.sha256(file_bytes).hexdigest()

        if document_id is not None:
            document = await self._documents.get(document_id)
            if document is None or document.project_id != project_id:
                raise ValueError(f"No document {document_id} in project {project_id}")
            existing = await self._versions.get_by_document_and_hash(document.id, content_hash)
            if existing is not None:
                return existing
            version_number = await self._versions.next_version_number(document.id)
        else:
            document = await self._documents.add(Document(project_id=project_id, title=filename))
            version_number = 1

        source_format = detect_format(filename)
        parser = get_parser(source_format)
        parsed = await asyncio.to_thread(parser.parse, file_bytes)
        metadata = extract_metadata(parsed, fallback_title=filename)
        if metadata.title and metadata.title != filename and document.title == filename:
            document.title = metadata.title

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

        normalized_text = unicodedata.normalize("NFC", parsed.text)
        text_chunks = self._chunker.chunk(normalized_text)
        if text_chunks:
            embeddings = await asyncio.to_thread(
                self._embedder.embed_documents, [c.text for c in text_chunks]
            )
            await self._chunks.add_many(
                [
                    Chunk(
                        document_version_id=version.id,
                        chunk_index=text_chunk.index,
                        text=text_chunk.text,
                        access_tag=access_tag,
                        embedding=embedding,
                    )
                    for text_chunk, embedding in zip(text_chunks, embeddings, strict=True)
                ]
            )

        await self._session.commit()

        try:
            from ragapp.modules.notifications.repository import send_notification

            await send_notification(
                session=self._session,
                title="Đánh chỉ mục tài liệu thành công",
                message=f"Tài liệu '{filename}' đã hoàn tất trích xuất và tạo {len(text_chunks)} đoạn vector.",
                type="success",
                project_id=project_id,
                link="/ingest",
            )
            await self._session.commit()
        except Exception:
            pass

        return version
