"""Maps inline `[n]` markers in generated text back to the source ScoredPassage
so the API/UI can render passage-level citations (proposal's core traceability
requirement) instead of opaque bracketed numbers."""

import re
from dataclasses import dataclass

from ragapp.retrieval.base import ScoredPassage

_MARKER_PATTERN = re.compile(r"\[(\d+)\]")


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
    score: float | None = None


def map_citations(answer_text: str, passages: list[ScoredPassage]) -> list[Citation]:
    """Returns one Citation per unique marker actually referenced in the answer
    text, ordered ascending by marker index (matching the numbered [n] labels
    a reader sees) — not every retrieved passage, only the ones the model
    cited."""
    seen: dict[int, Citation] = {}
    for match in _MARKER_PATTERN.finditer(answer_text):
        marker_index = int(match.group(1))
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
            score=passage.score,
        )
    return [seen[i] for i in sorted(seen)]

