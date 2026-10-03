import io

import openpyxl
import pytest

from ragapp.modules.citations.locator import parse_a1
from ragapp.modules.citations.sheet_grid import MAX_WINDOW_ROWS, build_sheet_grid


def _workbook() -> openpyxl.Workbook:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "SCREEN-004"
    ws["H5"], ws["I5"], ws["N5"] = "No", "Name", "Mô tả"
    ws.merge_cells("N5:Q5")
    for r in range(6, 400):
        ws.cell(r, 8).value = r - 5
        ws.cell(r, 9).value = f"Item {r - 5}"
    ws.column_dimensions["I"].width = 30
    # Round-trip so merged/used ranges behave as for an uploaded file.
    buf = io.BytesIO()
    wb.save(buf)
    return openpyxl.load_workbook(io.BytesIO(buf.getvalue()), data_only=True)


def test_parse_a1():
    assert parse_a1("H5:R12") == (5, 8, 12, 18)
    assert parse_a1("$AB$3") == (3, 28, 3, 28)
    assert parse_a1("not a range") is None


def test_grid_window_highlights_range_and_includes_header():
    grid = build_sheet_grid(_workbook(), "SCREEN-004", "H13:I14", padding=2, header_range="H5:Q5")
    assert grid.highlight is not None and (grid.highlight.row_start, grid.highlight.row_end) == (13, 14)
    assert grid.window.row_start <= 5  # header row pulled into view
    assert grid.window.row_end == 16
    assert grid.header_row == 5
    assert any(m.row_start == 5 and m.col_start == 14 and m.col_end == 17 for m in grid.merges)
    assert next(c for c in grid.columns if c.letter == "I").width == 30
    row13 = next(r for r in grid.rows if r.index == 13)
    assert [c.value for c in row13.cells] == ["8", "Item 8"]


def test_far_header_is_dropped_instead_of_hiding_cited_rows():
    grid = build_sheet_grid(_workbook(), "SCREEN-004", "H300:I301", padding=3, header_range="H5:Q5")
    assert grid.window.row_start == 297
    assert grid.window.row_end - grid.window.row_start + 1 <= MAX_WINDOW_ROWS


def test_unknown_sheet_raises():
    with pytest.raises(KeyError):
        build_sheet_grid(_workbook(), "missing", None)
