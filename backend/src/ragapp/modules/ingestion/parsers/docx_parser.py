"""DOCX parser that preserves document structure.

Headings ("Title", "Heading 1..9" and localised variants carrying an outline
level) are emitted as Markdown `#` headings and tables as Markdown tables, in
body order. The ingestion pipeline then records the active heading path of
each chunk as a `section` locator (see `attach_text_locators`).
"""

import io
import re

from docx import Document as DocxDocument
from docx.document import Document as DocxDocumentType
from docx.table import Table
from docx.text.paragraph import Paragraph

from ragapp.modules.ingestion.parsers.base import ParsedDocument

_W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_HEADING_STYLE_RE = re.compile(r"(?:heading|tiêu đề|見出し)\s*(\d)", re.IGNORECASE)


def _heading_level(paragraph: Paragraph) -> int | None:
    style = paragraph.style
    name = (style.name or "") if style is not None else ""
    if name.lower() == "title":
        return 1
    match = _HEADING_STYLE_RE.search(name)
    if match:
        return min(int(match.group(1)), 6)
    # Custom styles may still declare an outline level (0-based).
    ppr = paragraph._p.pPr
    lvl = ppr.find(f"{_W_NS}outlineLvl") if ppr is not None else None
    if lvl is None:
        return None
    try:
        return min(int(lvl.get(f"{_W_NS}val")) + 1, 6)
    except (TypeError, ValueError):
        return None


def _cell_text(text: str) -> str:
    return text.strip().replace("|", "\\|").replace("\n", "<br>")


def _table_markdown(table: Table) -> str:
    rows: list[list[str]] = []
    for row in table.rows:
        cells: list[str] = []
        seen: set[int] = set()
        for cell in row.cells:
            # Merged cells are returned repeatedly by python-docx; keep one copy.
            if id(cell._tc) in seen:
                continue
            seen.add(id(cell._tc))
            cells.append(_cell_text(cell.text))
        if any(cells):
            rows.append(cells)
    if not rows:
        return ""
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    lines = ["| " + " | ".join(rows[0]) + " |", "| " + " | ".join("---" for _ in range(width)) + " |"]
    lines.extend("| " + " | ".join(r) + " |" for r in rows[1:])
    return "\n".join(lines)


def _iter_body(doc: DocxDocumentType) -> list[Paragraph | Table]:
    items: list[Paragraph | Table] = []
    for child in doc.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            items.append(Paragraph(child, doc))
        elif tag == "tbl":
            items.append(Table(child, doc))
    return items


class DocxParser:
    def parse(self, file_bytes: bytes) -> ParsedDocument:
        doc = DocxDocument(io.BytesIO(file_bytes))
        parts: list[str] = []
        headings: list[str] = []
        for item in _iter_body(doc):
            if isinstance(item, Table):
                md = _table_markdown(item)
                if md:
                    parts.append(md)
                continue
            text = item.text.strip()
            if not text:
                continue
            level = _heading_level(item)
            if level is not None:
                parts.append(f"{'#' * level} {text}")
                headings.append(text)
            else:
                parts.append(text)

        core = doc.core_properties
        raw_metadata = {
            "title": core.title or None,
            "author": core.author or None,
            "version": core.revision,
            "headings": headings or None,
        }
        return ParsedDocument(
            text="\n\n".join(parts), raw_metadata={k: v for k, v in raw_metadata.items() if v}
        )
