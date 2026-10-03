from ragapp.modules.ingestion.parsers.base import ParsedDocument


class TextParser:
    def parse(self, file_bytes: bytes) -> ParsedDocument:
        return ParsedDocument(text=file_bytes.decode("utf-8", errors="replace"))
