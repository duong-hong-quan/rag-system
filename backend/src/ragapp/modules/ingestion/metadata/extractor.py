"""Normalizes each parser's raw_metadata into the common (title, author,
version, headings) shape attached to every resulting chunk (proposal
§components)."""

from dataclasses import dataclass

from ragapp.modules.ingestion.parsers.base import ParsedDocument


@dataclass(frozen=True)
class DocumentMetadata:
    title: str
    author: str | None = None
    version: str | None = None


def extract_metadata(parsed: ParsedDocument, fallback_title: str) -> DocumentMetadata:
    raw = parsed.raw_metadata
    return DocumentMetadata(
        title=raw.get("title") or fallback_title,
        author=raw.get("author"),
        version=raw.get("version"),
    )
