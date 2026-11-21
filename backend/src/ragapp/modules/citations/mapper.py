"""Maps inline `[n]` markers in generated text back to the source ScoredPassage
so the API/UI can render passage-level citations (the proposal's core
traceability requirement) instead of opaque bracketed numbers.

This is the single citation mapper; legacy import paths re-export it.
"""

import math
import re
from typing import Any

from ragapp.modules.citations.formatter import breadcrumb, legacy_flat_fields, resolve_locator
from ragapp.modules.citations.schemas import CitationDocument, CitationFlag, CitationOut, TableData
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.fusion import configured_max_fused_score

# Accepts [1], [1, 2], [#1], [^1], [#1, #2] — LLMs drift between these styles.
_BRACKET_CITATION_PATTERN = re.compile(r"\[(?:\^|#)?(\d+(?:\s*,\s*(?:\^|#)?\d+)*)\]")
_MEDIA_URL_PATTERN = re.compile(r"/api/documents/[^/]+/media/([^\s\)\"]+)")

# Legacy constant (k=60, unit weights); kept for import compatibility only.
MAX_RRF_SCORE = 2.0 / 61.0


def normalize_score(score: float | None) -> float | None:
    """Maps heterogeneous retriever/reranker scores onto [0, 1]. This is the only
    score normalisation in the system — the frontend must display it as-is."""
    if score is None:
        return None
    if score < 0.0 or score > 1.0:
        clamped = max(-20.0, min(20.0, score))
        return round(1.0 / (1.0 + math.exp(-clamped)), 4)
    # Unnormalised RRF fusion score: scale against the maximum reachable with the
    # configured k and weights (see fusion.configured_max_fused_score).
    max_rrf = configured_max_fused_score()
    if 0.0 < score <= max_rrf:
        return round(min(1.0, score / max_rrf), 4)
    return round(min(1.0, max(0.0, score)), 4)


def normalize_answer_markers(answer_text: str, max_marker: int | None = None) -> str:
    """Rewrites every marker variant to the canonical `[n]` / `[n, m]` form and
    drops numbers that point at no source, so clients only handle one format."""

    def _replace(match: re.Match[str]) -> str:
        nums: list[int] = []
        for raw in re.findall(r"\d+", match.group(0)):
            n = int(raw)
            if (max_marker is None or 1 <= n <= max_marker) and n not in nums:
                nums.append(n)
        return f"[{', '.join(str(n) for n in nums)}]" if nums else ""

    return _BRACKET_CITATION_PATTERN.sub(_replace, answer_text)


def _table_from_metadata(meta: dict[str, Any]) -> TableData | None:
    table = meta.get("table")
    if not isinstance(table, dict) or not table.get("headers"):
        return None
    try:
        return TableData.model_validate(table)
    except ValueError:
        return None


def build_citation(marker_index: int, passage: ScoredPassage) -> CitationOut:
    meta = passage.metadata or {}
    locator, is_legacy = resolve_locator(meta, passage.text)
    page_number, sheet_name = legacy_flat_fields(locator)
    flags: list[CitationFlag] = []
    if meta.get("deprecated"):
        flags.append("deprecated")
    if is_legacy:
        flags.append("legacy_locator")
    if (meta.get("confidence") or 1.0) < 0.6:
        flags.append("low_confidence")

    return CitationOut(
        marker_index=marker_index,
        passage_id=passage.passage_id,
        document_id=passage.document_id,
        snippet=passage.text,
        access_tag=passage.access_tag,
        score=normalize_score(passage.score),
        document_title=meta.get("document_title"),
        file_name=meta.get("file_name"),
        page_number=page_number if page_number is not None else meta.get("page_number"),
        sheet_name=sheet_name if sheet_name is not None else meta.get("sheet_name"),
        document=CitationDocument(
            document_id=meta.get("logical_document_id"),
            version_id=passage.document_id,
            title=meta.get("document_title"),
            file_name=meta.get("file_name"),
            source_format=meta.get("source_format"),
        ),
        locator=locator,
        breadcrumb=breadcrumb(locator),
        snippet_table=_table_from_metadata(meta),
        flags=flags,
    )


def map_citations(answer_text: str, passages: list[ScoredPassage]) -> list[CitationOut]:
    """Returns one citation per unique marker actually referenced in the answer,
    ordered ascending by marker index (matching the [n] labels a reader sees)."""
    seen: dict[int, CitationOut] = {}
    for match in _BRACKET_CITATION_PATTERN.finditer(answer_text):
        for num_str in re.findall(r"\d+", match.group(0)):
            marker_index = int(num_str)
            if marker_index in seen or not (1 <= marker_index <= len(passages)):
                continue
            seen[marker_index] = build_citation(marker_index, passages[marker_index - 1])

    # Passages whose embedded images were reproduced in the answer are implicit citations.
    for idx, passage in enumerate(passages, start=1):
        if idx in seen:
            continue
        passage_media = _MEDIA_URL_PATTERN.findall(passage.text)
        if passage_media and any(m in answer_text for m in passage_media):
            seen[idx] = build_citation(idx, passage)

    return [seen[i] for i in sorted(seen)]
