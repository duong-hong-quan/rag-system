"""OCR of scanned/handwritten PDFs is explicitly out of scope (proposal
§scope) — this handles text-layer PDFs only."""

import io

from pypdf import PdfReader

from ragapp.modules.ingestion.parsers.base import ParsedDocument


class PdfParser:
    def parse(self, file_bytes: bytes) -> ParsedDocument:
        reader = PdfReader(io.BytesIO(file_bytes))
        pages_content = []
        for page_idx, page in enumerate(reader.pages, start=1):
            page_text = (page.extract_text() or "").strip()
            if page_text:
                pages_content.append(f"[Page {page_idx}]\n{page_text}")
        text = "\n\n".join(pages_content)
        info = reader.metadata
        raw_metadata = {
            "title": info.title if info else None,
            "author": info.author if info else None,
            "total_pages": len(reader.pages),
        }
        return ParsedDocument(text=text, raw_metadata={k: v for k, v in raw_metadata.items() if v})

