"""Document intermediate representation (IR).

Parsers that understand document structure emit `Block`s: typed regions with a
canonical locator (see `ragapp.modules.citations.locator`). The structure-aware
chunker packs blocks into chunks and derives each chunk's locator from the
blocks it contains, so positions survive end to end without text heuristics.
"""

from dataclasses import dataclass, field
from typing import Any, Literal

BlockType = Literal["table", "text", "image"]


@dataclass
class TableGeometry:
    """Table body plus the spreadsheet coordinates needed to slice it."""

    headers: list[str]
    rows: list[list[str]]
    row_numbers: list[int]
    col_start: int
    col_end: int
    header_row: int | None = None
    # Index of the item-number column ("No"/"STT"/"#") inside `headers`, if any.
    key_col: int | None = None


@dataclass
class Block:
    type: BlockType
    # Markdown rendering used for embedding / LLM context.
    text: str
    # Serialized locator dict (validated by citations.locator on read).
    locator: dict[str, Any]
    # Packing boundary: blocks from different groups never share a chunk
    # (e.g. one worksheet, one PDF page range, one top-level section).
    group: str
    section_path: list[str] = field(default_factory=list)
    table: TableGeometry | None = None
    # Group-level key/value context repeated in every chunk (e.g. "Screen name").
    context: dict[str, str] = field(default_factory=dict)
    deprecated: bool = False
    confidence: float = 1.0
    media_urls: list[str] = field(default_factory=list)
