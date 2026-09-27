import asyncio
import re

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.embedding.base import EmbeddingModel
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.repository import ChunkRepository

_PAGE_REGEX = re.compile(r"\[Page\s+(\d+)\]", re.IGNORECASE)
_SHEET_REGEX = re.compile(r"###\s*Sheet:\s*([^\n\r\|>]+)", re.IGNORECASE)


def _extract_page_number(text: str) -> int | None:
    match = _PAGE_REGEX.search(text)
    return int(match.group(1)) if match else None


def _extract_sheet_name(text: str) -> str | None:
    match = _SHEET_REGEX.search(text)
    return match.group(1).strip() if match else None


class DenseRetriever:
    def __init__(self, session: AsyncSession, embedder: EmbeddingModel) -> None:
        self._chunks = ChunkRepository(session)
        self._embedder = embedder

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        query_embedding = await asyncio.to_thread(self._embedder.embed_query, query)
        rows = await self._chunks.search_by_vector(query_embedding, access_filter, top_k)
        return [
            ScoredPassage(
                passage_id=str(chunk.id),
                document_id=str(chunk.document_version_id),
                text=chunk.text,
                score=1.0 - float(distance),
                access_tag=chunk.access_tag,
                metadata={
                    "document_title": doc_title,
                    "file_name": file_name,
                    "page_number": _extract_page_number(chunk.text),
                    "sheet_name": _extract_sheet_name(chunk.text),
                },
                source_rank=rank,
                source_retriever="dense",
            )
            for rank, (chunk, distance, doc_title, file_name) in enumerate(rows, start=1)
        ]

