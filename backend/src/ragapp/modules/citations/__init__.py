"""Unified citation contract: locators, Citation v2 schema and the mapper."""

from ragapp.modules.citations.locator import (
    ImageLocator,
    Locator,
    PageLocator,
    SectionLocator,
    SheetLocator,
    parse_locator,
)
from ragapp.modules.citations.mapper import (
    build_citation,
    map_citations,
    normalize_answer_markers,
    normalize_score,
)
from ragapp.modules.citations.schemas import Citation, CitationDocument, CitationOut, TableData

__all__ = [
    "Citation",
    "CitationDocument",
    "CitationOut",
    "ImageLocator",
    "Locator",
    "PageLocator",
    "SectionLocator",
    "SheetLocator",
    "TableData",
    "build_citation",
    "map_citations",
    "normalize_answer_markers",
    "normalize_score",
    "parse_locator",
]
