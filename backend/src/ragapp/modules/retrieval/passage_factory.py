"""Single conversion from a stored chunk hit to a ScoredPassage.

All retrievers go through `passage_from_hit`, so passage metadata (and
therefore every citation) has one shape regardless of the retrieval backend.
Positions come from the persisted `chunk_metadata`; only chunks ingested before
structured metadata existed fall back to the legacy text heuristics.
"""

from typing import Any

from ragapp.modules.citations.formatter import legacy_flat_fields, resolve_locator
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.repository import ChunkHit


def passage_metadata(hit: ChunkHit) -> dict[str, Any]:
    chunk_meta: dict[str, Any] = dict(hit.chunk.chunk_metadata or {})
    locator, is_legacy = resolve_locator(chunk_meta, hit.chunk.text)
    page_number, sheet_name = legacy_flat_fields(locator)
    return {
        **chunk_meta,
        "locator": locator.model_dump(mode="json") if locator else None,
        "legacy_locator": is_legacy,
        "document_title": hit.document_title,
        "file_name": hit.file_name,
        "logical_document_id": hit.logical_document_id,
        "source_format": hit.source_format,
        "chunk_index": hit.chunk.chunk_index,
        # v1 keys still read by older consumers (prompt fallback, exports).
        "page_number": page_number,
        "sheet_name": sheet_name,
    }


def passage_from_hit(hit: ChunkHit, score: float, rank: int, retriever: str) -> ScoredPassage:
    return ScoredPassage(
        passage_id=str(hit.chunk.id),
        document_id=str(hit.chunk.document_version_id),
        text=hit.chunk.text,
        score=score,
        access_tag=hit.chunk.access_tag,
        metadata=passage_metadata(hit),
        source_rank=rank,
        source_retriever=retriever,
    )
