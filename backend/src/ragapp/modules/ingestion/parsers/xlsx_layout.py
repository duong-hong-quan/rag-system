"""Layout analysis for free-style, human-authored spreadsheets.

Specs written in Excel do not follow a fixed template: tables start at
arbitrary columns, section titles are typed inconsistently ("2.Action",
"2. Action"), key/value metadata sits in the first rows, notes are written next
to tables and mockup screenshots float over the grid. Hard-coding cell
positions is therefore impossible.

The analyzer scans each worksheet row by row and classifies rows into:

* key/value metadata  -> sheet context (repeated in every chunk of the sheet)
* section headings    -> section path of the following regions
* tables              -> header row + body rows, sliced by the header's columns
* free text           -> contiguous text regions (incl. notes beside tables)
* images              -> anchored by their top-left cell

Every emitted Block carries an exact A1 cell range, so a citation can point to
"SCREEN-004!H13:R13" instead of a whole sheet.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from openpyxl.worksheet.worksheet import Worksheet

from ragapp.modules.citations.locator import a1_range, column_letter
from ragapp.modules.ingestion.ir import Block, TableGeometry

# Numbered section title, e.g. "1. Mô tả màn hình", "2.Action", "3) API", "4.1 Check".
_SECTION_RE = re.compile(r"^\s*(\d+(?:\.\d+)*)\s*[\.\)]?\s*([^\W\d_].{0,58})$")
_KEY_COLUMN_NAMES = {"no", "no.", "stt", "#", "id", "item id", "tt"}
# Tokens that mark a worksheet as superseded (English, Vietnamese, Japanese).
_DEPRECATED_RE = re.compile(
    r"(?:\bbỏ\b|\bdeprecated\b|\bobsolete\b|\bunused\b|không dùng|\bold\b|廃止|削除)", re.IGNORECASE
)
# Common column titles (EN/VI/JA) that strongly indicate a header row.
_HEADER_WORDS = {
    "name", "type", "status", "description", "note", "question", "answer", "date",
    "tên", "loại", "mô tả", "ghi chú", "trạng thái", "câu hỏi", "trả lời", "nội dung",
    "内容", "ステータス", "備考", "回答",
}
_NUMERIC_RE = re.compile(r"^[\d.,:/\- ]+$")
_MAX_HEADER_CELL_LEN = 40
_MAX_TABLE_GAP_ROWS = 1
_MAX_TEXT_GAP_ROWS = 1


@dataclass
class _Cell:
    row: int
    col: int
    text: str
    bold: bool = False
    filled: bool = False


@dataclass
class _Row:
    index: int
    cells: dict[int, _Cell] = field(default_factory=dict)

    @property
    def cols(self) -> list[int]:
        return sorted(self.cells)

    def values(self) -> list[str]:
        return [self.cells[c].text for c in self.cols]


@dataclass
class SheetImage:
    url: str
    alt: str
    row: int  # 1-based
    col: int  # 1-based


def clean_cell_value(value: Any, number_format: str | None = None) -> str:
    """Normalises a cell value to text while preserving line breaks."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, datetime):
        if value.hour == value.minute == value.second == 0:
            return value.strftime("%Y-%m-%d")
        return value.strftime("%Y-%m-%d %H:%M")
    if isinstance(value, date):
        return value.strftime("%Y-%m-%d")
    text = str(value).replace("\r\n", "\n").replace("\r", "\n")
    lines = [ln.strip() for ln in text.split("\n")]
    return "\n".join(ln for ln in lines if ln).strip()


def recover_item_number(value: Any) -> str | None:
    """Excel silently converts item numbers such as "6.1" into dates (6 January).
    In an item-number column we restore the intended "day.month" notation."""
    if isinstance(value, datetime | date):
        return f"{value.day}.{value.month}"
    return None


def _md_cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", "<br>")


def _md_table(headers: list[str], rows: list[list[str]]) -> str:
    lines = ["| " + " | ".join(_md_cell(h) for h in headers) + " |"]
    lines.append("| " + " | ".join("---" for _ in headers) + " |")
    lines.extend("| " + " | ".join(_md_cell(v) for v in r) + " |" for r in rows)
    return "\n".join(lines)


def is_deprecated_sheet(name: str) -> bool:
    return bool(_DEPRECATED_RE.search(name))


class SheetLayoutAnalyzer:
    """Turns one worksheet into locator-carrying Blocks."""

    def __init__(self, sheet: Worksheet, images: Iterable[SheetImage] = ()) -> None:
        self._sheet = sheet
        self._name = sheet.title
        self._images = sorted(images, key=lambda im: (im.row, im.col))
        self._deprecated = is_deprecated_sheet(self._name)
        self.context: dict[str, str] = {}
        # (row, section_path) each time a section heading is entered.
        self._section_marks: list[tuple[int, list[str]]] = []

    # ------------------------------------------------------------------ load
    def _load_rows(self) -> list[_Row]:
        merged_children: set[tuple[int, int]] = set()
        for rng in self._sheet.merged_cells.ranges:
            for r in range(rng.min_row, rng.max_row + 1):
                for c in range(rng.min_col, rng.max_col + 1):
                    if (r, c) != (rng.min_row, rng.min_col):
                        merged_children.add((r, c))

        rows: dict[int, _Row] = {}
        # iter_rows over the used range only; empty cells are skipped cheaply.
        for row in self._sheet.iter_rows():
            for cell in row:
                value = cell.value
                if value is None or (cell.row, cell.column) in merged_children:
                    continue
                text = clean_cell_value(value, cell.number_format)
                if not text:
                    continue
                font = getattr(cell, "font", None)
                fill = getattr(cell, "fill", None)
                rows.setdefault(cell.row, _Row(cell.row)).cells[cell.column] = _Cell(
                    row=cell.row,
                    col=cell.column,
                    text=text,
                    bold=bool(font is not None and font.b),
                    filled=bool(fill is not None and fill.fill_type not in (None, "none")),
                )
        return [rows[r] for r in sorted(rows)]

    # -------------------------------------------------------------- classify
    @classmethod
    def _section_title(cls, row: _Row) -> str | None:
        found = cls._section_split(row)
        return found[0] if found else None

    @staticmethod
    def _section_split(row: _Row) -> tuple[str, list[_Cell]] | None:
        """A numbered title on a row with at most one short side note. A long
        description next to it means the row is a numbered paragraph instead."""
        cells = [row.cells[c] for c in row.cols]
        if not cells or len(cells) > 2:
            return None
        for idx, cell in enumerate(cells):
            match = _SECTION_RE.match(cell.text) if "\n" not in cell.text else None
            if not match:
                continue
            others = [c for j, c in enumerate(cells) if j != idx]
            if any(len(o.text) > 60 or "\n" in o.text for o in others):
                return None
            return f"{match.group(1)}. {match.group(2).strip()}", others
        return None

    @staticmethod
    def _caption(row: _Row) -> str | None:
        if len(row.cells) != 1:
            return None
        text = next(iter(row.cells.values())).text
        if "\n" in text or len(text) > 80 or text.endswith(":") or _NUMERIC_RE.match(text):
            return None
        return text

    @staticmethod
    def _header_cells(row: _Row) -> tuple[list[_Cell], list[_Cell]]:
        """(header cells, leading side-note cells). Notes such as "Sidebar - left:"
        typed just left of a table header are not columns of that table."""
        cells = [row.cells[c] for c in row.cols]
        lead: list[_Cell] = []
        while cells and (
            cells[0].text.endswith(":")
            or "\n" in cells[0].text
            or len(cells[0].text) > _MAX_HEADER_CELL_LEN
        ):
            lead.append(cells.pop(0))
        return cells, lead

    @staticmethod
    def _kv_pairs(row: _Row) -> list[tuple[str, str]] | None:
        """`Label:` cells followed by a value cell, e.g. "Screen name:" | "Login"."""
        cols = row.cols
        pairs: list[tuple[str, str]] = []
        labels = 0
        i = 0
        while i < len(cols):
            text = row.cells[cols[i]].text
            if text.endswith(":") and len(text) <= 40:
                labels += 1
                if i + 1 < len(cols) and not row.cells[cols[i + 1]].text.endswith(":"):
                    pairs.append((text.rstrip(":").strip(), row.cells[cols[i + 1]].text))
                    i += 2
                    continue
            i += 1
        return pairs if labels and labels * 2 >= len(cols) - 1 else None

    @classmethod
    def _looks_like_header(cls, row: _Row, nxt: _Row | None, strict: bool = False) -> bool:
        """Header = >=3 short labels, none numeric, aligned with the next row.
        `strict` (used inside a table) additionally requires header styling or a
        key-column name so ordinary body rows never split the table."""
        cells, _lead = cls._header_cells(row)
        if len(cells) < 2:
            return False
        if any("\n" in c.text or len(c.text) > _MAX_HEADER_CELL_LEN for c in cells):
            return False
        if any(c.text.endswith(":") for c in cells):
            return False
        lower = {c.text.strip().lower() for c in cells}
        styled = sum(1 for c in cells if c.bold or c.filled)
        keyword = bool(lower & (_KEY_COLUMN_NAMES | _HEADER_WORDS))
        numeric = sum(1 for c in cells if _NUMERIC_RE.match(c.text))
        # Body rows carry numbers; a header may hold at most one (e.g. a row
        # counter typed in the corner cell) and only when otherwise clearly a header.
        if numeric > 1 or (numeric == 1 and not (keyword and styled * 2 >= len(cells) - 1)):
            return False
        if nxt is None:
            return False
        span = (min(c.col for c in cells), max(c.col for c in cells))
        inside = [c for c in nxt.cols if span[0] <= c <= span[1]]
        aligned = len(inside) >= max(2, int(0.5 * len(nxt.cols)))
        strong = keyword or styled * 2 >= len(cells)
        if strict:
            return aligned and strong
        if len(cells) == 2:
            return aligned and (strong or numeric == 0)
        return aligned and (strong or len(cells) >= 4)

    # ------------------------------------------------------------------ main
    def analyze(self) -> list[Block]:
        rows = self._load_rows()
        blocks: list[Block] = []
        section_path: list[str] = []
        # Path from numbered headings only; unnumbered table captions hang below it.
        numbered_path: list[str] = []
        text_buf: list[_Cell] = []

        def flush_text() -> None:
            # One block per sheet row: the chunker re-packs neighbouring rows, so a
            # chunk's range covers only the rows it actually contains.
            by_row: dict[int, list[_Cell]] = {}
            for cell in text_buf:
                by_row.setdefault(cell.row, []).append(cell)
            for r in sorted(by_row):
                blocks.append(self._text_block(by_row[r], list(section_path)))
            text_buf.clear()

        i = 0
        last_text_row = -10
        while i < len(rows):
            row = rows[i]
            nxt = rows[i + 1] if i + 1 < len(rows) else None

            section = self._section_split(row)
            if section is not None:
                flush_text()
                title, side_notes = section
                numbered_path = self._push_section(numbered_path, title)
                section_path = list(numbered_path)
                self._section_marks.append((row.index, list(section_path)))
                text_buf.extend(side_notes)
                last_text_row = row.index
                i += 1
                continue

            pairs = self._kv_pairs(row)
            if pairs is not None and not blocks:
                # Leading key/value rows (before any content) describe the whole sheet.
                for k, v in pairs:
                    self.context.setdefault(k, v)
                i += 1
                continue

            caption = self._caption(row)
            if caption and nxt is not None and self._looks_like_header(nxt, rows[i + 2] if i + 2 < len(rows) else None):
                # A lone short line right above a table header is that table's title.
                flush_text()
                section_path = [*numbered_path, caption]
                self._section_marks.append((row.index, list(section_path)))
                i += 1
                continue

            if self._looks_like_header(row, nxt):
                flush_text()
                table_block, side_cells, i = self._consume_table(rows, i, list(section_path))
                blocks.append(table_block)
                for side in self._group_cells(side_cells):
                    for r in sorted({c.row for c in side}):
                        row_cells = [c for c in side if c.row == r]
                        blocks.append(self._text_block(row_cells, list(section_path), confidence=0.8))
                continue

            if text_buf and row.index - last_text_row > _MAX_TEXT_GAP_ROWS + 1:
                flush_text()
            text_buf.extend(row.cells[c] for c in row.cols)
            last_text_row = row.index
            i += 1

        flush_text()
        blocks.extend(self._image_blocks())
        for b in blocks:
            b.context = dict(self.context)
            b.deprecated = self._deprecated
        return blocks

    @staticmethod
    def _push_section(path: list[str], title: str) -> list[str]:
        """Dotted numbering defines depth: "2." is level 1, "2.1" is level 2."""
        depth = title.split(" ", 1)[0].rstrip(".").count(".") + 1
        return [*path[: depth - 1], title]

    # ----------------------------------------------------------------- table
    def _consume_table(
        self, rows: list[_Row], start: int, section_path: list[str]
    ) -> tuple[Block, list[_Cell], int]:
        header = rows[start]
        header_cells, lead_cells = self._header_cells(header)
        header_cols = [c.col for c in header_cells]
        col_start, col_end = min(header_cols), max(header_cols)
        headers = [c.text for c in header_cells]
        key_col = next(
            (idx for idx, h in enumerate(headers) if h.strip().lower() in _KEY_COLUMN_NAMES), None
        )

        body: list[list[str]] = []
        row_numbers: list[int] = []
        side_cells: list[_Cell] = list(lead_cells)
        prev_index = header.index
        i = start + 1
        while i < len(rows):
            row = rows[i]
            if row.index - prev_index > _MAX_TABLE_GAP_ROWS + 1:
                break
            if self._section_title(row) is not None:
                break
            inside = [c for c in row.cols if col_start <= c <= col_end]
            if not inside:
                break
            nxt = rows[i + 1] if i + 1 < len(rows) else None
            if body and self._looks_like_header(row, nxt, strict=True):
                break  # a new table starts right below
            values: list[str] = []
            for pos, hc in enumerate(header_cols):
                # A value belongs to the header column at or left of it.
                upper = header_cols[pos + 1] if pos + 1 < len(header_cols) else col_end + 1
                parts = [row.cells[c].text for c in inside if hc <= c < upper]
                values.append("\n".join(parts))
            if key_col is not None:
                raw = self._sheet.cell(row.index, header_cols[key_col]).value
                fixed = recover_item_number(raw)
                if fixed:
                    values[key_col] = fixed
            body.append(values)
            row_numbers.append(row.index)
            side_cells.extend(row.cells[c] for c in row.cols if not col_start <= c <= col_end)
            prev_index = row.index
            i += 1

        last_row = row_numbers[-1] if row_numbers else header.index
        geometry = TableGeometry(
            headers=headers,
            rows=body,
            row_numbers=row_numbers,
            col_start=col_start,
            col_end=col_end,
            header_row=header.index,
            key_col=key_col,
        )
        locator = {
            "kind": "sheet",
            "sheet": self._name,
            "range": a1_range(header.index, col_start, last_row, col_end),
            "row_start": header.index,
            "row_end": last_row,
            "header_range": a1_range(header.index, col_start, header.index, col_end),
            "section_path": section_path,
            "item_key": None,
        }
        block = Block(
            type="table",
            text=_md_table(headers, body),
            locator=locator,
            group=self._name,
            section_path=section_path,
            table=geometry,
        )
        return block, side_cells, i

    # ------------------------------------------------------------------ text
    @staticmethod
    def _group_cells(cells: list[_Cell]) -> list[list[_Cell]]:
        """Splits side notes into vertically contiguous groups."""
        groups: list[list[_Cell]] = []
        for cell in sorted(cells, key=lambda c: (c.row, c.col)):
            if groups and cell.row - groups[-1][-1].row <= _MAX_TEXT_GAP_ROWS + 1:
                groups[-1].append(cell)
            else:
                groups.append([cell])
        return groups

    def _text_block(
        self, cells: list[_Cell], section_path: list[str], confidence: float = 1.0
    ) -> Block:
        r0, r1 = min(c.row for c in cells), max(c.row for c in cells)
        c0, c1 = min(c.col for c in cells), max(c.col for c in cells)
        lines: list[str] = []
        current_row = None
        row_parts: list[str] = []
        for cell in sorted(cells, key=lambda c: (c.row, c.col)):
            if cell.row != current_row and row_parts:
                lines.append(" | ".join(row_parts))
                row_parts = []
            current_row = cell.row
            row_parts.append(cell.text)
        if row_parts:
            lines.append(" | ".join(row_parts))
        return Block(
            type="text",
            text="\n".join(lines),
            locator={
                "kind": "sheet",
                "sheet": self._name,
                "range": a1_range(r0, c0, r1, c1),
                "row_start": r0,
                "row_end": r1,
                "header_range": None,
                "section_path": section_path,
                "item_key": None,
            },
            group=self._name,
            section_path=section_path,
            confidence=confidence,
        )

    # ---------------------------------------------------------------- images
    def _image_blocks(self) -> list[Block]:
        result: list[Block] = []
        for img in self._images:
            # Section whose heading sits at or above the image's anchor row.
            section: list[str] = []
            for mark_row, mark_path in self._section_marks:
                if mark_row <= img.row:
                    section = mark_path
            cell = f"{column_letter(img.col)}{img.row}"
            result.append(
                Block(
                    type="image",
                    text=f"![{img.alt}]({img.url})",
                    locator={
                        "kind": "sheet",
                        "sheet": self._name,
                        "range": cell,
                        "row_start": img.row,
                        "row_end": img.row,
                        "header_range": None,
                        "section_path": section,
                        "item_key": None,
                    },
                    group=self._name,
                    section_path=section,
                    media_urls=[img.url],
                )
            )
        return result


def build_sheet_aliases(blocks: list[Block], sheet_names: list[str]) -> dict[str, dict[str, str]]:
    """Detects table-of-contents style tables (one column listing other sheet
    names) and returns {sheet_name: {header: value, ...}} so every chunk of a
    sheet can carry its human-readable title (e.g. SCREEN-004 -> "Quản lý Order")."""
    names = {n.strip(): n for n in sheet_names}
    aliases: dict[str, dict[str, str]] = {}
    for block in blocks:
        table = block.table
        if table is None or len(table.rows) < 3:
            continue
        for col in range(len(table.headers)):
            hits = [r for r in table.rows if col < len(r) and r[col].strip() in names]
            keys = [r[col].strip() for r in hits]
            # A table of contents lists each sheet once; change logs repeat them.
            if len(hits) < 3 or len(set(keys)) != len(keys):
                continue
            for r in hits:
                sheet = names[r[col].strip()]
                info = {
                    h: v.replace("\n", " ")
                    for h, v in zip(table.headers, r, strict=False)
                    if v and h and h != table.headers[col] and h.strip().lower() not in _KEY_COLUMN_NAMES
                }
                aliases.setdefault(sheet, {}).update(info)
            break
    return aliases
