import io
from datetime import datetime

import openpyxl
from openpyxl.styles import Font

from ragapp.modules.ingestion.chunking.base import TextChunk
from ragapp.modules.ingestion.chunking.structure_aware import (
    StructureAwareChunker,
    attach_text_locators,
)
from ragapp.modules.ingestion.parsers.xlsx_parser import XlsxParser


def _spec_workbook() -> bytes:
    """A small free-style spec: metadata row, numbered sections, a table that
    starts at column H, a side note left of it, an Excel-mangled item number,
    a table-of-contents sheet and a deprecated sheet."""
    wb = openpyxl.Workbook()
    toc = wb.active
    toc.title = "Table of contents"
    toc.append(["#", "Screen code", "Screen name"])
    for i, (code, name) in enumerate(
        [("SCREEN-001", "Login"), ("SCREEN-002", "Home"), ("SCREEN-OLD-bỏ", "Legacy")], start=1
    ):
        toc.append([i, code, name])
    for cell in toc[1]:
        cell.font = Font(bold=True)

    ws = wb.create_sheet("SCREEN-001")
    ws["E1"], ws["F1"], ws["I1"], ws["J1"] = "Project name:", "OPEN EX", "Screen name:", "Login"
    ws["H4"] = "1. Mô tả màn hình"
    ws["G5"] = "Sidebar:"
    for col, label in zip("HIJN", ["No", "Name", "Type", "Mô tả"], strict=True):
        ws[f"{col}5"] = label
        ws[f"{col}5"].font = Font(bold=True)
    ws["G6"] = "left note"
    ws["H6"], ws["I6"], ws["J6"], ws["N6"] = 1, "Email", "Input", "Email field\nrequired"
    ws["H7"], ws["I7"], ws["J7"] = datetime(2024, 1, 6), "Password", "Input"  # typed "6.1"
    ws["H8"], ws["I8"], ws["J8"] = 2, "Login", "Button"
    ws["H11"] = "2.Action"
    ws["I12"] = "Click Login to submit the form"

    old = wb.create_sheet("SCREEN-OLD-bỏ")
    old["A1"], old["B1"], old["C1"] = "No", "Name", "Type"
    old["A2"], old["B2"], old["C2"] = 1, "X", "Button"
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _blocks(sheet: str):
    doc = XlsxParser().parse(_spec_workbook())
    return [b for b in doc.blocks if b.group == sheet]


def test_table_is_located_by_header_not_fixed_columns():
    tables = [b for b in _blocks("SCREEN-001") if b.type == "table"]
    assert len(tables) == 1
    table = tables[0]
    assert table.table is not None
    assert table.table.headers == ["No", "Name", "Type", "Mô tả"]
    assert table.locator["range"] == "H5:N8"
    assert table.locator["header_range"] == "H5:N5"
    assert table.section_path == ["1. Mô tả màn hình"]
    assert table.table.row_numbers == [6, 7, 8]
    # Line breaks inside cells are preserved for the UI.
    assert table.table.rows[0][3] == "Email field\nrequired"


def test_excel_date_in_item_column_is_restored():
    table = next(b for b in _blocks("SCREEN-001") if b.type == "table")
    assert table.table is not None
    assert [r[0] for r in table.table.rows] == ["1", "6.1", "2"]


def test_side_notes_and_sections_become_separate_text_blocks():
    texts = [b for b in _blocks("SCREEN-001") if b.type == "text"]
    notes = [b for b in texts if "left note" in b.text]
    assert notes and notes[0].locator["range"].startswith("G")
    action = [b for b in texts if "Click Login" in b.text]
    assert action and action[0].section_path == ["2. Action"]
    assert action[0].locator["range"] == "I12"


def test_sheet_context_from_key_values_and_table_of_contents():
    block = _blocks("SCREEN-001")[0]
    assert block.context["Project name"] == "OPEN EX"
    assert block.context["Screen name"] == "Login"


def test_deprecated_sheet_is_flagged():
    blocks = _blocks("SCREEN-OLD-bỏ")
    assert blocks and all(b.deprecated for b in blocks)
    assert not any(b.deprecated for b in _blocks("SCREEN-001"))


def test_chunker_splits_tables_into_row_groups_with_exact_ranges():
    table = next(b for b in _blocks("SCREEN-001") if b.type == "table")
    chunks = StructureAwareChunker(max_tokens=30).chunk_blocks([table])
    assert len(chunks) >= 2
    ranges = [c.metadata["locator"]["range"] for c in chunks]
    assert ranges[0].startswith("H6:N")
    for chunk in chunks:
        meta = chunk.metadata
        assert chunk.text.startswith("### Sheet: SCREEN-001")
        assert "| No | Name | Type | Mô tả |" in chunk.text  # header repeated
        assert meta["table"]["row_numbers"]
        assert meta["locator"]["row_start"] == meta["table"]["row_numbers"][0]
        assert meta["locator"]["row_end"] == meta["table"]["row_numbers"][-1]


def test_pdf_chunks_get_page_spans():
    chunks = [
        TextChunk(index=0, text="[Page 1] intro text [Page 2] more"),
        TextChunk(index=1, text="continued from page two [Page 3] end"),
        TextChunk(index=2, text="still page three"),
    ]
    located = attach_text_locators(chunks, "pdf")
    spans = [(c.metadata["locator"]["page_start"], c.metadata["locator"]["page_end"]) for c in located]
    assert spans == [(1, 2), (2, 3), (3, 3)]


def test_markdown_chunks_get_heading_paths():
    chunks = [
        TextChunk(index=0, text="# Guide\nintro\n## Install\nsteps"),
        TextChunk(index=1, text="more install steps\n## Usage\nrun it"),
    ]
    located = attach_text_locators(chunks, "markdown")
    assert located[0].metadata["locator"]["heading_path"] == ["Guide"]
    assert located[1].metadata["locator"]["heading_path"] == ["Guide", "Install"]
