"""Query Intent Classifier module for Adaptive RAG retrieval.

Distinguishes between POINT_LOOKUP (targeted fact retrieval) and
AGGREGATE_LIST (comprehensive list & statistical summarization).
"""

from enum import Enum
import re
from typing import Set


class QueryIntent(str, Enum):
    POINT_LOOKUP = "point_lookup"
    AGGREGATE_LIST = "aggregate_list"


# Multilingual keyword dictionary for intent classification
VIETNAMESE_AGGREGATE_KEYWORDS: Set[str] = {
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

ENGLISH_AGGREGATE_KEYWORDS: Set[str] = {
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

DEFAULT_AGGREGATE_KEYWORDS: Set[str] = VIETNAMESE_AGGREGATE_KEYWORDS.union(
    ENGLISH_AGGREGATE_KEYWORDS
)

_TICKET_ID_REGEX = re.compile(r"(#\d+|ticket\s*\d+|wp\s*\d+)", re.IGNORECASE)


class IntentClassifier:
    """Classifies queries into POINT_LOOKUP or AGGREGATE_LIST intent.

    Supports configurable keyword sets for multi-language compatibility.
    """

    def __init__(self, aggregate_keywords: Set[str] | None = None):
        self._keywords = aggregate_keywords or DEFAULT_AGGREGATE_KEYWORDS

    def classify(self, query: str) -> QueryIntent:
        text = query.lower().strip()

        # Determine if query contains aggregate/list intent keywords
        has_aggregate_kw = any(kw in text for kw in self._keywords)

        # If user queries a specific ticket ID without explicit aggregate keywords -> POINT_LOOKUP
        if _TICKET_ID_REGEX.search(text) and not has_aggregate_kw:
            return QueryIntent.POINT_LOOKUP

        # If aggregate keywords are present -> AGGREGATE_LIST
        if has_aggregate_kw:
            return QueryIntent.AGGREGATE_LIST

        return QueryIntent.POINT_LOOKUP

