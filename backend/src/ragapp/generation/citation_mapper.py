"""Maps inline `[n]` markers in generated text back to the source ScoredPassage
so the API/UI can render passage-level citations (proposal's core traceability
requirement) instead of opaque bracketed numbers."""

import re
from dataclasses import dataclass

from ragapp.retrieval.base import ScoredPassage

_BRACKET_CITATION_PATTERN = re.compile(
    r"\[(?:\^|#)?(\d+(?:\s*,\s*(?:\^|#)?\d+)*)\]"
)


@dataclass(frozen=True)
class Citation:
    marker_index: int
    passage_id: str
    document_id: str  # DocumentVersion.id — the exact version cited, not the logical document
    snippet: str
    access_tag: str
    document_title: str | None = None
    file_name: str | None = None
    page_number: int | None = None
    sheet_name: str | None = None
    score: float | None = None


MAX_RRF_SCORE = 2.0 / 61.0


def _normalize_score(score: float | None) -> float | None:
    if score is None:
        return None
    if score < 0.0 or score > 1.0:
        import math
        clamped = max(-20.0, min(20.0, score))
        return round(1.0 / (1.0 + math.exp(-clamped)), 4)
    # If the score is an unnormalized RRF fusion score (typically <= 0.05 with k=60),
    # normalize against max possible 2-retriever RRF score (2.0 / 61.0).
    if 0.0 < score <= 0.05:
        return round(min(1.0, score / MAX_RRF_SCORE), 4)
    return round(min(1.0, max(0.0, score)), 4)


def map_citations(answer_text: str, passages: list[ScoredPassage]) -> list[Citation]:
    """Returns one Citation per unique marker actually referenced in the answer
    text, ordered ascending by marker index (matching the numbered [n] labels
    a reader sees) — supporting single, grouped [1, 2], and prefixed [#1] / [^1] citations."""
    seen: dict[int, Citation] = {}
    for match in _BRACKET_CITATION_PATTERN.finditer(answer_text):
        for num_str in re.findall(r"\d+", match.group(0)):
            marker_index = int(num_str)
            if marker_index in seen or not (1 <= marker_index <= len(passages)):
                continue
            passage = passages[marker_index - 1]
            seen[marker_index] = Citation(
                marker_index=marker_index,
                passage_id=passage.passage_id,
                document_id=passage.document_id,
                snippet=passage.text,
                access_tag=passage.access_tag,
                document_title=passage.metadata.get("document_title"),
                file_name=passage.metadata.get("file_name"),
                page_number=passage.metadata.get("page_number"),
                sheet_name=passage.metadata.get("sheet_name"),
                score=_normalize_score(passage.score),
            )

    # Also include passages whose images or media were embedded into answer_text
    for idx, passage in enumerate(passages, start=1):
        if idx in seen:
            continue
        passage_media = re.findall(r"/api/documents/[^/]+/media/([^\s\)\"]+)", passage.text)
        if passage_media and any(m in answer_text for m in passage_media):
            seen[idx] = Citation(
                marker_index=idx,
                passage_id=passage.passage_id,
                document_id=passage.document_id,
                snippet=passage.text,
                access_tag=passage.access_tag,
                document_title=passage.metadata.get("document_title"),
                file_name=passage.metadata.get("file_name"),
                page_number=passage.metadata.get("page_number"),
                sheet_name=passage.metadata.get("sheet_name"),
                score=_normalize_score(passage.score),
            )

    return [seen[i] for i in sorted(seen)]

