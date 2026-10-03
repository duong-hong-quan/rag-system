import io

from docx import Document as DocxDocument

from ragapp.modules.ingestion.parsers.base import ParsedDocument


class DocxParser:
    def parse(self, file_bytes: bytes) -> ParsedDocument:
        doc = DocxDocument(io.BytesIO(file_bytes))
        text = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
        core = doc.core_properties
        raw_metadata = {
            "title": core.title or None,
            "author": core.author or None,
            "version": core.revision,
        }
        return ParsedDocument(text=text, raw_metadata={k: v for k, v in raw_metadata.items() if v})
