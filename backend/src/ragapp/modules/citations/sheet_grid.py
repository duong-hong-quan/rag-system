"""Original-sheet preview: a window of the real worksheet around a cited range.

The frontend renders this grid (merged cells, column letters, row numbers) and
highlights the cited `SheetLocator.range`, so a reader verifies a citation
against the source cells instead of a re-rendered snippet.
"""

import io
import threading
from collections import OrderedDict
from collections.abc import Callable

import openpyxl
from openpyxl.workbook.workbook import Workbook
from openpyxl.worksheet.worksheet import Worksheet
from pydantic import BaseModel

from ragapp.modules.citations.locator import column_letter, parse_a1
from ragapp.modules.ingestion.parsers.xlsx_layout import clean_cell_value

MAX_WINDOW_ROWS = 150
MAX_WINDOW_COLS = 40
_DEFAULT_SPAN_ROWS = 40


class GridRect(BaseModel):
    row_start: int
    col_start: int
    row_end: int
    col_end: int


class GridColumn(BaseModel):
    index: int
    letter: str
    width: float | None = None


class GridCell(BaseModel):
    col: int
    value: str


class GridRow(BaseModel):
    index: int
    cells: list[GridCell]


class SheetGridOut(BaseModel):
    sheet: str
    range: str | None
    window: GridRect
    columns: list[GridColumn]
    rows: list[GridRow]
    merges: list[GridRect]
    highlight: GridRect | None
    header_row: int | None = None
    truncated: bool = False


class _WorkbookCache:
    """Tiny LRU so paging through citations of one spec does not re-parse a
    multi-megabyte workbook on every request."""

    def __init__(self, size: int = 4) -> None:
        self._size = size
        self._items: OrderedDict[str, Workbook] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: str, loader: Callable[[], bytes]) -> Workbook:
        with self._lock:
            if key in self._items:
                self._items.move_to_end(key)
                return self._items[key]
        wb = openpyxl.load_workbook(io.BytesIO(loader()), data_only=True)
        with self._lock:
            self._items[key] = wb
            while len(self._items) > self._size:
                self._items.popitem(last=False)
        return wb


workbook_cache = _WorkbookCache()


def _used_bounds(ws: Worksheet) -> tuple[int, int]:
    """(last row, last col) that actually hold a value — `max_row` is often
    inflated by formatting to ~1000 rows in hand-written specs."""
    last_r, last_c = 1, 1
    for row in ws.iter_rows():
        for cell in row:
            if cell.value not in (None, ""):
                last_r = max(last_r, cell.row)
                last_c = max(last_c, cell.column)
    return last_r, last_c


def build_sheet_grid(
    wb: Workbook,
    sheet: str,
    rng: str | None,
    padding: int = 3,
    header_range: str | None = None,
) -> SheetGridOut:
    if sheet not in wb.sheetnames:
        raise KeyError(sheet)
    ws = wb[sheet]
    last_r, last_c = _used_bounds(ws)
    box = parse_a1(rng)
    header_box = parse_a1(header_range)

    if box:
        r0, c0, r1, c1 = box
        bottom = min(last_r, r1 + padding)
        top = max(1, r0 - padding)
        if header_box and header_box[0] < top and bottom - (header_box[0] - 1) <= MAX_WINDOW_ROWS:
            # Show the table header too, as long as the cited rows still fit.
            top = max(1, header_box[0] - 1)
        # Columns cover the whole table width (header) so cited rows read in context.
        hc0, hc1 = (header_box[1], header_box[3]) if header_box else (c0, c1)
        left = max(1, min(c0, hc0) - padding)
        right = min(max(last_c, c1, hc1), max(c1, hc1) + padding)
    else:
        top, bottom, left, right = 1, min(last_r, _DEFAULT_SPAN_ROWS), 1, last_c

    truncated = False
    if bottom - top + 1 > MAX_WINDOW_ROWS:
        bottom, truncated = top + MAX_WINDOW_ROWS - 1, True
    if right - left + 1 > MAX_WINDOW_COLS:
        right, truncated = left + MAX_WINDOW_COLS - 1, True

    rows: list[GridRow] = []
    for r in range(top, bottom + 1):
        cells = []
        for c in range(left, right + 1):
            text = clean_cell_value(ws.cell(r, c).value)
            if text:
                cells.append(GridCell(col=c, value=text))
        rows.append(GridRow(index=r, cells=cells))

    columns = []
    for c in range(left, right + 1):
        letter = column_letter(c)
        dim = ws.column_dimensions.get(letter)
        columns.append(GridColumn(index=c, letter=letter, width=dim.width if dim and dim.width else None))

    merges = []
    for m in ws.merged_cells.ranges:
        if m.max_row < top or m.min_row > bottom or m.max_col < left or m.min_col > right:
            continue
        merges.append(
            GridRect(
                row_start=max(m.min_row, top),
                col_start=max(m.min_col, left),
                row_end=min(m.max_row, bottom),
                col_end=min(m.max_col, right),
            )
        )

    highlight = GridRect(row_start=box[0], col_start=box[1], row_end=box[2], col_end=box[3]) if box else None
    return SheetGridOut(
        sheet=sheet,
        range=rng,
        window=GridRect(row_start=top, col_start=left, row_end=bottom, col_end=right),
        columns=columns,
        rows=rows,
        merges=merges,
        highlight=highlight,
        header_row=header_box[0] if header_box else None,
        truncated=truncated,
    )
