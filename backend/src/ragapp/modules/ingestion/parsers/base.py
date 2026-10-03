"""Strategy interface so a new format is a drop-in `Parser`, registered in
`registry.py`, with no changes to the ingestion pipeline itself."""

from dataclasses import dataclass, field
from typing import Protocol

from ragapp.modules.ingestion.ir import Block


@dataclass(frozen=True)
class ParsedDocument:
    text: str
    # Raw, format-specific hints (e.g. docx core-properties, PDF /Info dict)
    # for metadata.extractor to turn into title/author/version/headings.
    raw_metadata: dict = field(default_factory=dict)
    media_files: list[tuple[str, bytes, str]] = field(default_factory=list)
    # Structured regions with locators. When non-empty the pipeline chunks
    # from blocks (structure-aware) instead of the flat `text`.
    blocks: list[Block] = field(default_factory=list)


class Parser(Protocol):
    def parse(self, file_bytes: bytes) -> ParsedDocument: ...
