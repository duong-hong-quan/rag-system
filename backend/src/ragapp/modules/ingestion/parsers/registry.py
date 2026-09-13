from ragapp.modules.ingestion.parsers.base import Parser
from ragapp.modules.ingestion.parsers.docx_parser import DocxParser
from ragapp.modules.ingestion.parsers.markdown_parser import MarkdownParser
from ragapp.modules.ingestion.parsers.pdf_parser import PdfParser
from ragapp.modules.ingestion.parsers.text_parser import TextParser
from ragapp.modules.ingestion.parsers.xlsx_parser import XlsxParser

_PARSERS: dict[str, Parser] = {
    "pdf": PdfParser(),
    "docx": DocxParser(),
    "markdown": MarkdownParser(),
    "text": TextParser(),
    "xlsx": XlsxParser(),
}

_EXTENSION_TO_FORMAT = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".md": "markdown",
    ".markdown": "markdown",
    ".txt": "text",
    ".xlsx": "xlsx",
    ".xls": "xlsx",
}


def get_parser(source_format: str) -> Parser:
    try:
        return _PARSERS[source_format]
    except KeyError as exc:
        raise ValueError(f"No parser registered for format: {source_format}") from exc


def detect_format(filename: str) -> str:
    for ext, fmt in _EXTENSION_TO_FORMAT.items():
        if filename.lower().endswith(ext):
            return fmt
    raise ValueError(f"Unrecognized file extension for: {filename}")
