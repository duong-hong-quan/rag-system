"""OCR of scanned/handwritten PDFs is explicitly out of scope (proposal
§scope) — this handles text-layer PDFs only."""

import io

from pypdf import PdfReader

from ragapp.ingestion.parsers.base import ParsedDocument


class PdfParser:
    def parse(self, file_bytes: bytes) -> ParsedDocument:
        reader = PdfReader(io.BytesIO(file_bytes))
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
        info = reader.metadata
        raw_metadata = {
            "title": info.title if info else None,
            "author": info.author if info else None,
        }
        return ParsedDocument(text=text, raw_metadata={k: v for k, v in raw_metadata.items() if v})
