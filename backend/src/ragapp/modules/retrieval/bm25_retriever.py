import re

from rank_bm25 import BM25Okapi
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.repository import ChunkRepository

_PAGE_REGEX = re.compile(r"\[Page\s+(\d+)\]", re.IGNORECASE)
_SHEET_REGEX = re.compile(r"###\s*Sheet:\s*([^\n\r\|>]+)", re.IGNORECASE)


def _tokenize(text: str) -> list[str]:
    return text.lower().split()


def _extract_page_number(text: str) -> int | None:
    match = _PAGE_REGEX.search(text)
    return int(match.group(1)) if match else None


def _extract_sheet_name(text: str) -> str | None:
    match = _SHEET_REGEX.search(text)
    return match.group(1).strip() if match else None


class BM25Retriever:
    def __init__(self, session: AsyncSession) -> None:
        self._chunks = ChunkRepository(session)

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        # 1. Primary: PostgreSQL native Full-Text Search with index
        db_rows = await self._chunks.search_by_text(query, access_filter, top_k)
        if db_rows:
            return [
                ScoredPassage(
                    passage_id=str(chunk.id),
                    document_id=str(chunk.document_version_id),
                    text=chunk.text,
                    score=float(score),
                    access_tag=chunk.access_tag,
                    metadata={
                        "document_title": doc_title,
                        "file_name": file_name,
                        "page_number": _extract_page_number(chunk.text),
                        "sheet_name": _extract_sheet_name(chunk.text),
                    },
                    source_rank=rank,
                    source_retriever="bm25",
                )
                for rank, (chunk, score, doc_title, file_name) in enumerate(db_rows, start=1)
            ]

        # 2. Secondary fallback: in-memory BM25Okapi (safe candidate pool of max 500 chunks)
        candidates_with_meta = await self._chunks.fetch_allowed(access_filter, limit=500)
        if not candidates_with_meta:
            return []

        chunks = [c for c, _, _ in candidates_with_meta]
        corpus_tokens = [_tokenize(c.text) for c in chunks]
        bm25 = BM25Okapi(corpus_tokens)
        scores = bm25.get_scores(_tokenize(query))

        ranked = sorted(
            zip(candidates_with_meta, scores, strict=True), key=lambda cs: cs[1], reverse=True
        )
        return [
            ScoredPassage(
                passage_id=str(chunk.id),
                document_id=str(chunk.document_version_id),
                text=chunk.text,
                score=float(score),
                access_tag=chunk.access_tag,
                metadata={
                    "document_title": doc_title,
                    "file_name": file_name,
                    "page_number": _extract_page_number(chunk.text),
                    "sheet_name": _extract_sheet_name(chunk.text),
                },
                source_rank=rank,
                source_retriever="bm25",
            )
            for rank, ((chunk, doc_title, file_name), score) in enumerate(ranked[:top_k], start=1)
        ]

