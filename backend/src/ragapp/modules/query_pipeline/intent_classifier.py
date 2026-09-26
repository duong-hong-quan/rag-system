"""Query Intent Classifier module for Adaptive RAG retrieval.

Distinguishes between POINT_LOOKUP (targeted fact retrieval) and
AGGREGATE_LIST (comprehensive list & statistical summarization).
"""

import re
from enum import StrEnum


class QueryIntent(StrEnum):
    POINT_LOOKUP = "point_lookup"
    AGGREGATE_LIST = "aggregate_list"


# Multilingual keyword dictionary for intent classification
VIETNAMESE_AGGREGATE_KEYWORDS: set[str] = {
    "danh sách",
    "liệt kê",
    "tổng",
    "tổng số",
    "bao nhiêu",
    "tóm tắt",
    "tất cả",
    "báo cáo",
    "thống kê",
    "toàn bộ",
    "tổng hợp",
}

ENGLISH_AGGREGATE_KEYWORDS: set[str] = {
    "list",
    "summary",
    "total",
    "all",
    "count",
    "overview",
    "report",
    "bugs",
    "tasks",
    "tickets",
    "show all",
    "summarize",
}

DEFAULT_AGGREGATE_KEYWORDS: set[str] = VIETNAMESE_AGGREGATE_KEYWORDS.union(
    ENGLISH_AGGREGATE_KEYWORDS
)

_TICKET_ID_REGEX = re.compile(r"(#\d+|ticket\s*\d+|wp\s*\d+)", re.IGNORECASE)


class IntentClassifier:
    """Classifies queries into POINT_LOOKUP or AGGREGATE_LIST intent.

    Supports configurable keyword sets for multi-language compatibility.
    """

    def __init__(self, aggregate_keywords: set[str] | None = None):
        self._keywords = aggregate_keywords or DEFAULT_AGGREGATE_KEYWORDS
        escaped_kws = sorted([re.escape(kw) for kw in self._keywords], key=len, reverse=True)
        pattern = r"(?<!\w)(" + "|".join(escaped_kws) + r")(?!\w)"
        self._regex = re.compile(pattern, re.IGNORECASE)

    def classify(self, query: str) -> QueryIntent:
        text = query.lower().strip()

        # Determine if query contains aggregate/list intent keywords with boundary matching
        has_aggregate_kw = bool(self._regex.search(text))

        # If user queries a specific ticket ID without explicit aggregate keywords -> POINT_LOOKUP
        if _TICKET_ID_REGEX.search(text) and not has_aggregate_kw:
            return QueryIntent.POINT_LOOKUP

        # If aggregate keywords are present -> AGGREGATE_LIST
        if has_aggregate_kw:
            return QueryIntent.AGGREGATE_LIST

        return QueryIntent.POINT_LOOKUP

