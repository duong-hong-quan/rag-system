"""OCR of scanned/handwritten PDFs is explicitly out of scope (proposal
§scope) — this handles text-layer PDFs only.

Besides the flat text, the parser emits one IR block per paragraph with a
`page` locator and a normalised bounding box (top-left origin, 0..1), so a
citation can highlight the exact region on the rendered page. Paragraph
geometry is reconstructed from pypdf's text-show callbacks; headings are
detected by font size and become the section path of following paragraphs.
"""

import io
import statistics
from dataclasses import dataclass, field

from pypdf import PageObject, PdfReader

from ragapp.modules.ingestion.ir import Block
from ragapp.modules.ingestion.parsers.base import ParsedDocument

_LINE_TOLERANCE = 0.45  # fraction of font size for "same baseline"
_PARAGRAPH_GAP = 1.6  # vertical gap (in line heights) that starts a new paragraph
_HEADING_RATIO = 1.25  # font size vs body median to count as a heading
_CHAR_WIDTH = 0.5  # average glyph width as a fraction of font size


@dataclass
class _Fragment:
    x: float
    y: float  # baseline, PDF user space (origin bottom-left)
    text: str
    size: float


@dataclass
class _Line:
    y: float
    size: float
    frags: list[_Fragment] = field(default_factory=list)

    @property
    def text(self) -> str:
        sorted_frags = sorted(self.frags, key=lambda f: f.x)
        if not sorted_frags:
            return ""
        out: list[str] = []
        prev_f: _Fragment | None = None
        for f in sorted_frags:
            frag_raw = f.text
            if not frag_raw:
                continue
            if prev_f is not None:
                prev_text = prev_f.text.rstrip()
                # Estimate where previous fragment ended
                prev_end_x = prev_f.x + len(prev_text) * prev_f.size * _CHAR_WIDTH
                gap = f.x - prev_end_x
                threshold = 0.28 * min(prev_f.size, f.size)
                if gap >= threshold or frag_raw.startswith(" ") or prev_f.text.endswith(" "):
                    out.append(" ")
            out.append(frag_raw.strip())
            prev_f = f
        return "".join(out).strip()

    @property
    def x0(self) -> float:
        return min(f.x for f in self.frags)

    @property
    def x1(self) -> float:
        return max(f.x + len(f.text) * f.size * _CHAR_WIDTH for f in self.frags)


def _collect_fragments(page: PageObject) -> list[_Fragment]:
    frags: list[_Fragment] = []

    def visitor(text: str, cm: list[float], tm: list[float], _font: object, font_size: float) -> None:
        if not text:
            return
        text = text.replace("\x00", " ")
        if not text.strip():
            return
        # Text-space origin mapped through the text matrix and the CTM.
        x = tm[4] * cm[0] + tm[5] * cm[2] + cm[4]
        y = tm[4] * cm[1] + tm[5] * cm[3] + cm[5]
        scale = abs(tm[3] * cm[3]) or abs(tm[0] * cm[0]) or 1.0
        size = max(float(font_size) * scale, 1.0)
        for offset, part in enumerate(text.split("\n")):
            part_clean = part.replace("\x00", " ").strip()
            if part_clean:
                frags.append(_Fragment(x=x, y=y - offset * size * 1.2, text=part_clean, size=size))

    try:
        page.extract_text(visitor_text=visitor)
    except Exception:
        return []
    return frags


def _group_lines(frags: list[_Fragment]) -> list[_Line]:
    lines: list[_Line] = []
    for frag in sorted(frags, key=lambda f: (-f.y, f.x)):
        if lines and abs(lines[-1].y - frag.y) <= _LINE_TOLERANCE * max(frag.size, lines[-1].size):
            lines[-1].frags.append(frag)
            lines[-1].size = max(lines[-1].size, frag.size)
        else:
            lines.append(_Line(y=frag.y, size=frag.size, frags=[frag]))
    return [ln for ln in lines if ln.text]


def _group_paragraphs(lines: list[_Line]) -> list[list[_Line]]:
    paragraphs: list[list[_Line]] = []
    for line in lines:
        if paragraphs:
            prev = paragraphs[-1][-1]
            gap = prev.y - line.y
            same_style = abs(prev.size - line.size) < 0.15 * prev.size
            if gap <= _PARAGRAPH_GAP * max(prev.size, line.size) and same_style:
                paragraphs[-1].append(line)
                continue
        paragraphs.append([line])
    return paragraphs


def _bbox(paragraph: list[_Line], width: float, height: float, x_off: float, y_off: float) -> list[float]:
    top = max(ln.y + ln.size for ln in paragraph) - y_off
    bottom = min(ln.y - 0.25 * ln.size for ln in paragraph) - y_off
    left = min(ln.x0 for ln in paragraph) - x_off
    right = max(ln.x1 for ln in paragraph) - x_off

    def clamp(v: float) -> float:
        return round(min(1.0, max(0.0, v)), 4)

    return [clamp(left / width), clamp(1 - top / height), clamp(right / width), clamp(1 - bottom / height)]


class PdfParser:
    def parse(self, file_bytes: bytes) -> ParsedDocument:
        reader = PdfReader(io.BytesIO(file_bytes))
        pages_content: list[str] = []
        page_paragraphs: list[tuple[int, PageObject, list[list[_Line]]]] = []
        sizes: list[float] = []

        for page_idx, page in enumerate(reader.pages, start=1):
            page_text = (page.extract_text() or "").replace("\x00", " ").strip()
            if page_text:
                pages_content.append(f"[Page {page_idx}]\n{page_text}")
            paragraphs = _group_paragraphs(_group_lines(_collect_fragments(page)))
            page_paragraphs.append((page_idx, page, paragraphs))
            sizes.extend(ln.size for para in paragraphs for ln in para)

        blocks = self._blocks(page_paragraphs, statistics.median(sizes) if sizes else 0.0)
        info = reader.metadata
        raw_metadata = {
            "title": info.title if info else None,
            "author": info.author if info else None,
            "total_pages": len(reader.pages),
        }
        return ParsedDocument(
            text="\n\n".join(pages_content),
            raw_metadata={k: v for k, v in raw_metadata.items() if v},
            blocks=blocks,
        )

    @staticmethod
    def _blocks(
        page_paragraphs: list[tuple[int, PageObject, list[list[_Line]]]], body_size: float
    ) -> list[Block]:
        blocks: list[Block] = []
        section: list[str] = []
        for page_idx, page, paragraphs in page_paragraphs:
            box = page.mediabox
            width, height = float(box.width) or 1.0, float(box.height) or 1.0
            x_off, y_off = float(box.left), float(box.bottom)
            for para in paragraphs:
                text = "\n".join(ln.text for ln in para)
                is_heading = (
                    body_size > 0
                    and len(para) <= 2
                    and len(text) <= 120
                    and max(ln.size for ln in para) >= _HEADING_RATIO * body_size
                )
                if is_heading:
                    section = [text.replace("\n", " ")]
                blocks.append(
                    Block(
                        type="text",
                        text=f"## {text}" if is_heading else text,
                        locator={
                            "kind": "page",
                            "page_start": page_idx,
                            "page_end": page_idx,
                            "bbox": _bbox(para, width, height, x_off, y_off),
                        },
                        group=f"page-{page_idx}",
                        section_path=list(section),
                    )
                )
        return blocks
