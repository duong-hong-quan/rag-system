"""Orchestrates parse -> metadata -> chunk -> embed -> upsert (proposal
§components, Figure: offline ingestion data flow).

A document belongs to a project and has a stable logical identity across
re-uploads: pass `document_id` to add a new version to an existing document,
or omit it to create a new one. Idempotent per-document on `content_hash` —
re-uploading identical content to the same document is a no-op rather than a
pointless new version. Original bytes go to S3/MinIO; Postgres only stores
the object key (see storage/s3_storage.py).
"""

import asyncio
import hashlib
import mimetypes
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.embedding.base import EmbeddingModel
from ragapp.ingestion.chunking.base import Chunker
from ragapp.ingestion.metadata.access_tags import validate_access_tag
from ragapp.ingestion.metadata.extractor import extract_metadata
from ragapp.ingestion.parsers.registry import detect_format, get_parser
from ragapp.persistence.models.chunk import Chunk
from ragapp.persistence.models.document import Document
from ragapp.persistence.models.document_version import DocumentVersion
from ragapp.persistence.repositories.chunk_repo import ChunkRepository
from ragapp.persistence.repositories.document_repo import DocumentRepository
from ragapp.persistence.repositories.document_version_repo import DocumentVersionRepository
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
        parsed = get_parser(source_format).parse(file_bytes)
        metadata = extract_metadata(parsed, fallback_title=filename)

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

        text_chunks = self._chunker.chunk(parsed.text)
        if text_chunks:
            embeddings = self._embedder.embed_documents([c.text for c in text_chunks])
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
        return version
