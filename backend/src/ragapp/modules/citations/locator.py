"""Canonical source locators.

A locator pins a chunk (and therefore a citation) to an exact position inside
the original document. Locators are computed ONCE at ingestion time, persisted
in `chunks.chunk_metadata["locator"]`, and never re-derived from chunk text at
query time. The frontend renders citations purely by `locator.kind`, so adding
a new document format means adding a locator kind, not new UI heuristics.
"""

import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, TypeAdapter, ValidationError


class SheetLocator(BaseModel):
    """A rectangular cell range inside one worksheet (XLSX/CSV)."""

    kind: Literal["sheet"] = "sheet"
    sheet: str
    # A1 notation of the cited cells, e.g. "H13:R15".
    range: str | None = None
    row_start: int | None = None
    row_end: int | None = None
    # A1 range of the table header row the cited rows belong to, e.g. "H5:R5".
    header_range: str | None = None
    # Human-authored section headings above the range, e.g. ["1. Mô tả màn hình"].
    section_path: list[str] = Field(default_factory=list)
    # Value of the item-number column ("No"/"STT") for the first cited row.
    item_key: str | None = None


class PageLocator(BaseModel):
    """A page span inside a paginated document (PDF)."""

    kind: Literal["page"] = "page"
    page_start: int
    page_end: int | None = None
    # Normalised [x0, y0, x1, y1] in 0..1 page coordinates, when known.
    bbox: list[float] | None = None


class SectionLocator(BaseModel):
    """A heading-scoped region of a flowing document (DOCX/Markdown/text/ticket)."""

    kind: Literal["section"] = "section"
    heading_path: list[str] = Field(default_factory=list)
    block_index: int | None = None
    line_start: int | None = None
    line_end: int | None = None


class ImageLocator(BaseModel):
    """An embedded image, optionally anchored to a sheet cell or a page."""

    kind: Literal["image"] = "image"
    media_url: str
    anchor_sheet: str | None = None
    anchor_cell: str | None = None
    anchor_page: int | None = None


Locator = Annotated[
    SheetLocator | PageLocator | SectionLocator | ImageLocator,
    Field(discriminator="kind"),
]

_LOCATOR_ADAPTER: TypeAdapter[Any] = TypeAdapter(Locator)


def parse_locator(raw: Any) -> SheetLocator | PageLocator | SectionLocator | ImageLocator | None:
    """Validates a persisted locator dict; returns None for missing/invalid data
    so a malformed legacy row can never break citation rendering."""
    if not raw:
        return None
    try:
        return _LOCATOR_ADAPTER.validate_python(raw)  # type: ignore[no-any-return]
    except ValidationError:
        return None


def column_letter(col: int) -> str:
    """1-based column index -> Excel column letters (1 -> A, 28 -> AB)."""
    letters = ""
    while col > 0:
        col, rem = divmod(col - 1, 26)
        letters = chr(65 + rem) + letters
    return letters


def a1_range(row_start: int, col_start: int, row_end: int, col_end: int) -> str:
    start = f"{column_letter(col_start)}{row_start}"
    end = f"{column_letter(col_end)}{row_end}"
    return start if start == end else f"{start}:{end}"


_A1_RE = re.compile(r"^\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$")


def column_index(letters: str) -> int:
    """Excel column letters -> 1-based index (A -> 1, AB -> 28)."""
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n


def parse_a1(rng: str | None) -> tuple[int, int, int, int] | None:
    """"H5:R12" -> (row_start, col_start, row_end, col_end); None if invalid."""
    if not rng:
        return None
    m = _A1_RE.match(rng.strip().upper())
    if not m:
        return None
    c0, r0 = column_index(m.group(1)), int(m.group(2))
    c1, r1 = (column_index(m.group(3)), int(m.group(4))) if m.group(3) else (c0, r0)
    return min(r0, r1), min(c0, c1), max(r0, r1), max(c0, c1)
