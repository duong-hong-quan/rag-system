"""Orchestrates parse -> metadata -> chunk -> embed -> upsert (proposal
§components, Figure: offline ingestion data flow). Idempotent on
`content_hash` so re-uploading the same file is a no-op rather than a
duplicate.
"""

import hashlib

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.embedding.base import EmbeddingModel
from ragapp.ingestion.chunking.base import Chunker
from ragapp.ingestion.metadata.access_tags import validate_access_tag
from ragapp.ingestion.metadata.extractor import extract_metadata
from ragapp.ingestion.parsers.registry import detect_format, get_parser
from ragapp.persistence.models.chunk import Chunk
from ragapp.persistence.models.document import Document
from ragapp.persistence.repositories.chunk_repo import ChunkRepository
from ragapp.persistence.repositories.document_repo import DocumentRepository


class IngestionPipeline:
    def __init__(self, session: AsyncSession, chunker: Chunker, embedder: EmbeddingModel) -> None:
        self._session = session
        self._chunker = chunker
        self._embedder = embedder
        self._documents = DocumentRepository(session)
        self._chunks = ChunkRepository(session)

    async def ingest(self, filename: str, file_bytes: bytes, access_tag: str) -> Document:
        access_tag = validate_access_tag(access_tag)
        content_hash = hashlib.sha256(file_bytes).hexdigest()

        existing = await self._documents.get_by_content_hash(content_hash)
        if existing is not None:
            return existing

        source_format = detect_format(filename)
        parsed = get_parser(source_format).parse(file_bytes)
        metadata = extract_metadata(parsed, fallback_title=filename)

        document = await self._documents.add(
            Document(
                title=metadata.title,
                source_format=source_format,
                content_hash=content_hash,
                access_tag=access_tag,
                doc_metadata={"author": metadata.author, "version": metadata.version},
            )
        )

        text_chunks = self._chunker.chunk(parsed.text)
        if text_chunks:
            embeddings = self._embedder.embed_documents([c.text for c in text_chunks])
            await self._chunks.add_many(
                [
                    Chunk(
                        document_id=document.id,
                        chunk_index=text_chunk.index,
                        text=text_chunk.text,
                        access_tag=access_tag,
                        embedding=embedding,
                    )
                    for text_chunk, embedding in zip(text_chunks, embeddings, strict=True)
                ]
            )

        await self._session.commit()
        return document
