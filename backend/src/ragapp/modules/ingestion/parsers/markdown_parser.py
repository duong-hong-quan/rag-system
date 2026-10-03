import re

from ragapp.modules.ingestion.parsers.base import ParsedDocument

_TITLE_HEADING = re.compile(r"^#\s+(.+)$", re.MULTILINE)


class MarkdownParser:
    def parse(self, file_bytes: bytes) -> ParsedDocument:
        text = file_bytes.decode("utf-8", errors="replace")
        heading_match = _TITLE_HEADING.search(text)
        raw_metadata = {"title": heading_match.group(1).strip()} if heading_match else {}
        return ParsedDocument(text=text, raw_metadata=raw_metadata)
