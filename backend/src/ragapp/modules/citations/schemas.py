"""Citation v2 contract shared by the API, persisted messages and the frontend.

Backward compatibility: the flat v1 fields (`document_id` = version id,
`document_title`, `file_name`, `page_number`, `sheet_name`, `snippet`) are kept
so messages persisted before v2 still validate. New clients must read
`document`, `locator`, `breadcrumb` and `snippet_table` instead.
"""

from typing import Literal

from pydantic import BaseModel, Field

from ragapp.modules.citations.locator import Locator


class TableData(BaseModel):
    """Structured table snippet so the UI never has to re-parse markdown."""

    headers: list[str]
    rows: list[list[str]]
    # Original spreadsheet row numbers, aligned with `rows` (None if unknown).
    row_numbers: list[int] | None = None


class CitationDocument(BaseModel):
    # Logical Document id (needed for /documents/{doc}/versions/{ver} routes).
    document_id: str | None = None
    # Exact DocumentVersion whose chunk was cited.
    version_id: str
    title: str | None = None
    file_name: str | None = None
    source_format: str | None = None


CitationFlag = Literal["deprecated", "low_confidence", "legacy_locator"]


class CitationOut(BaseModel):
    schema_version: int = 2
    marker_index: int
    passage_id: str
    # v1 field: DocumentVersion id. Prefer `document.version_id`.
    document_id: str
    snippet: str
    access_tag: str
    score: float | None = None

    # ---- v1 flat metadata (kept for persisted messages) ----
    document_title: str | None = None
    file_name: str | None = None
    page_number: int | None = None
    sheet_name: str | None = None

    # ---- v2 canonical fields ----
    document: CitationDocument | None = None
    locator: Locator | None = None
    # Data-only location trail, e.g. ["SCREEN-004", "1. Mô tả màn hình", "H13:R13"].
    breadcrumb: list[str] = Field(default_factory=list)
    snippet_table: TableData | None = None
    flags: list[CitationFlag] = Field(default_factory=list)


# Domain alias: the generator produces the same model the API returns.
Citation = CitationOut
