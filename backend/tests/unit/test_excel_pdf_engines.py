"""Engine selection, LibreOffice/Gotenberg adapters and ReportLab layout limits."""

import io
import subprocess
from datetime import date, datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import openpyxl
import pytest
from pypdf import PdfReader

from ragapp.modules.ingestion.converters import excel_to_pdf as conv


def _book(*sheets):
    workbook = openpyxl.Workbook()
    workbook.remove(workbook.active)
    for title, rows in sheets:
        sheet = workbook.create_sheet(title)
        for row in rows:
            sheet.append(row)
    out = io.BytesIO()
    workbook.save(out)
    return out.getvalue()


def _pdf_text(pdf):
    return "\n".join(page.extract_text() for page in PdfReader(io.BytesIO(pdf)).pages)


@pytest.mark.parametrize(
    "value, expected",
    [
        (None, ""),
        (True, "TRUE"),
        (False, "FALSE"),
        (7, "7"),
        (3.0, "3"),
        (2.50, "2.5"),
        (1 / 3, "0.3333"),
        (date(2026, 1, 2), "2026-01-02"),
        (datetime(2026, 1, 2), "2026-01-02"),
        (datetime(2026, 1, 2, 3, 4, 5), "2026-01-02 03:04:05"),
        ("  a\x00b ", "ab"),
    ],
)
def test_format_cell_value(value, expected):
    assert conv._format_cell_value(value) == expected


def test_format_cell_value_when_strftime_fails():
    class Broken:
        def strftime(self, fmt):
            raise ValueError("year out of range")

        def __str__(self):
            return " raw "

    assert conv._format_cell_value(Broken()) == "raw"


@pytest.mark.parametrize(
    "rows, expected",
    [
        ([], []),
        ([[None, None]], []),
        ([[]], []),
        # leading/trailing blank rows and the unused middle column are trimmed
        ([[None], ["a", None, "b"], ["c"], [None, ""]], [["a", "b"], ["c", ""]]),
    ],
)
def test_extract_worksheet_table(rows, expected):
    sheet = SimpleNamespace(title="S", iter_rows=lambda values_only: iter(rows))

    assert conv._extract_worksheet_table(sheet) == expected


def test_extract_worksheet_table_survives_unreadable_sheets():
    sheet = SimpleNamespace(title="S", iter_rows=MagicMock(side_effect=ValueError("corrupt")))

    assert conv._extract_worksheet_table(sheet) == []


# --- fonts ----------------------------------------------------------------------


@pytest.fixture
def fonts(monkeypatch):
    register = MagicMock()
    monkeypatch.setattr(conv, "_UNICODE_FONT_NAME", "Helvetica")
    monkeypatch.setattr(conv, "_UNICODE_BOLD_FONT_NAME", "Helvetica-Bold")
    monkeypatch.setattr(conv, "TTFont", lambda name, path: (name, path))
    monkeypatch.setattr(conv.pdfmetrics, "registerFont", register)

    def install(existing, candidates=(("reg.ttf", "bold.ttf"),)):
        monkeypatch.setattr(conv, "_FONT_CANDIDATES", list(candidates))
        monkeypatch.setattr(conv.os.path, "exists", lambda p: p in existing)
        return register

    return install


def test_unicode_font_registration_is_cached(fonts):
    register = fonts({"reg.ttf", "bold.ttf"})

    assert conv._init_unicode_fonts() == ("CustomUnicodeSans", "CustomUnicodeSansBold")
    assert conv._init_unicode_fonts() == ("CustomUnicodeSans", "CustomUnicodeSansBold")
    assert register.call_count == 2


def test_unicode_font_without_bold_face_reuses_regular(fonts):
    fonts({"reg.ttf"})

    assert conv._init_unicode_fonts() == ("CustomUnicodeSans", "CustomUnicodeSans")


def test_unicode_font_skips_broken_and_missing_candidates(fonts):
    register = fonts({"bad.ttf"}, (("absent.ttf", "x"), ("bad.ttf", "y")))
    register.side_effect = OSError("unreadable font")

    assert conv._init_unicode_fonts() == ("Helvetica", "Helvetica-Bold")
    register.assert_called_once_with(("CustomUnicodeSans", "bad.ttf"))


# --- LibreOffice ----------------------------------------------------------------


def _fake_soffice(monkeypatch, output=b"%PDF-office", returncode=0, error=None):
    calls = []

    def run(cmd, env, capture_output, timeout, check):
        outdir = Path(cmd[cmd.index("--outdir") + 1])
        calls.append(SimpleNamespace(cmd=cmd, env=env, timeout=timeout, input=Path(cmd[-1]).read_bytes()))
        if error:
            raise error
        if output is not None:
            (outdir / "input.pdf").write_bytes(output)
        return SimpleNamespace(returncode=returncode, stderr=b"oops")

    monkeypatch.setattr(conv.shutil, "which", lambda name: "/usr/bin/soffice" if name == "soffice" else None)
    monkeypatch.setattr(conv.subprocess, "run", run)
    return calls


def test_libreoffice_is_skipped_when_not_installed(monkeypatch):
    run = MagicMock()
    monkeypatch.setattr(conv.shutil, "which", lambda name: None)
    monkeypatch.setattr(conv.subprocess, "run", run)

    assert conv.convert_xlsx_to_pdf_libreoffice(b"x") is None
    run.assert_not_called()


def test_libreoffice_converts_in_an_isolated_profile(monkeypatch):
    calls = _fake_soffice(monkeypatch)

    assert conv.convert_xlsx_to_pdf_libreoffice(b"XLSX") == b"%PDF-office"

    (call,) = calls
    assert call.input == b"XLSX"
    assert call.cmd[:2] == ["/usr/bin/soffice", "--headless"]
    assert call.env["HOME"] == str(Path(call.cmd[-1]).parent)
    assert call.timeout == 90


@pytest.mark.parametrize(
    "kwargs",
    [
        {"returncode": 1},
        {"output": None},
        {"output": b""},
        {"error": subprocess.TimeoutExpired("soffice", 90)},
    ],
    ids=["nonzero-exit", "no-output", "empty-output", "timeout"],
)
def test_libreoffice_failures_return_none(monkeypatch, kwargs):
    _fake_soffice(monkeypatch, **kwargs)

    assert conv.convert_xlsx_to_pdf_libreoffice(b"x") is None


# --- Gotenberg and engine order -------------------------------------------------


@pytest.mark.parametrize("status, content", [(500, b"err"), (200, b"")])
def test_gotenberg_rejects_bad_responses(monkeypatch, status, content):
    seen = {}

    def post(self, url, **kwargs):
        seen.update(url=url, data=kwargs["data"])
        return httpx.Response(status, content=content)

    monkeypatch.setattr(httpx.Client, "post", post)

    assert conv.convert_xlsx_to_pdf_gotenberg(b"x", "http://pdf.test/", landscape=False) is None
    assert seen == {"url": "http://pdf.test/forms/libreoffice/convert", "data": {}}


@pytest.mark.parametrize(
    "url, gotenberg, office, expected, called",
    [
        ("http://pdf.test", b"G", b"L", b"G", ["gotenberg"]),
        ("http://pdf.test", None, b"L", b"L", ["gotenberg", "office"]),
        (None, b"G", b"L", b"L", ["office"]),
        (None, None, None, b"R", ["office", "reportlab"]),
    ],
)
def test_conversion_engine_order(monkeypatch, url, gotenberg, office, expected, called):
    order = []

    def engine(name, result):
        def run(data, *args):
            assert data == b"prepared"
            order.append(name)
            return result

        return run

    monkeypatch.setattr("ragapp.core.config.get_settings", lambda: SimpleNamespace(gotenberg_url=url))
    monkeypatch.setattr(conv, "prepare_xlsx_for_pdf_rendering", lambda data: b"prepared")
    monkeypatch.setattr(conv, "convert_xlsx_to_pdf_gotenberg", engine("gotenberg", gotenberg))
    monkeypatch.setattr(conv, "convert_xlsx_to_pdf_libreoffice", engine("office", office))
    monkeypatch.setattr(conv, "convert_xlsx_to_pdf_reportlab", engine("reportlab", b"R"))

    assert conv.convert_xlsx_to_pdf(b"raw") == expected
    assert order == called


# --- preprocessing and ReportLab ------------------------------------------------


def test_prepare_keeps_unreadable_input_unchanged():
    assert conv.prepare_xlsx_for_pdf_rendering(b"not a workbook") == b"not a workbook"


def test_prepare_clears_page_breaks_and_respects_author_widths():
    from openpyxl.worksheet.pagebreak import Break

    workbook = openpyxl.Workbook()
    sheet = workbook.active
    sheet.append(["a" * 100, "short\nmuch longer second line"])
    sheet.column_dimensions["A"].width = 12
    sheet.row_breaks.append(Break(id=1))
    sheet.col_breaks.append(Break(id=1))
    raw = io.BytesIO()
    workbook.save(raw)

    prepared = openpyxl.load_workbook(io.BytesIO(conv.prepare_xlsx_for_pdf_rendering(raw.getvalue())))
    out = prepared.active

    assert list(out.row_breaks.brk) == [] and list(out.col_breaks.brk) == []
    assert out.column_dimensions["A"].width == 12
    assert out.column_dimensions["B"].width == len("much longer second line") + 2


@pytest.mark.parametrize("columns, landscape_width", [(3, 842), (15, 1191)])
def test_reportlab_page_size_follows_column_count(columns, landscape_width):
    pdf = conv.convert_xlsx_to_pdf_reportlab(_book(("S", [[f"c{i}" for i in range(columns)]])))

    box = PdfReader(io.BytesIO(pdf)).pages[0].mediabox
    assert round(float(box.width)) == landscape_width
    assert box.width > box.height


def test_reportlab_truncates_very_long_sheets_with_a_notice():
    rows = [[f"row{i}"] for i in range(1003)]

    text = _pdf_text(conv.convert_xlsx_to_pdf_reportlab(_book(("Big", rows))))

    assert "row999" in text
    assert "row1000" not in text
    assert "3 hàng khác" in text


def test_reportlab_escapes_markup_and_renders_empty_workbooks():
    text = _pdf_text(conv.convert_xlsx_to_pdf_reportlab(_book(("R&D", [["<b>not bold</b>", "x & y"]]))))
    assert "<b>not bold</b>" in text and "x & y" in text and "R&D" in text

    assert "Empty spreadsheet" in _pdf_text(conv.convert_xlsx_to_pdf_reportlab(_book(("Blank", []))))


def test_reportlab_omits_hidden_sheets():
    workbook = openpyxl.Workbook()
    workbook.active["A1"] = "shown"
    hidden = workbook.create_sheet("Draft")
    hidden["A1"] = "concealed"
    hidden.sheet_state = "hidden"
    raw = io.BytesIO()
    workbook.save(raw)

    text = _pdf_text(conv.convert_xlsx_to_pdf_reportlab(raw.getvalue()))

    assert "shown" in text and "concealed" not in text
