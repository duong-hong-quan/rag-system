import io

import openpyxl

from ragapp.modules.ingestion.converters.excel_to_pdf import (
    convert_xlsx_to_pdf,
    prepare_xlsx_for_pdf_rendering,
)
from ragapp.modules.ingestion.parsers.pdf_parser import PdfParser


def _make_workbook_bytes(sheets_data: dict[str, list[list[object]]]) -> bytes:
    wb = openpyxl.Workbook()
    # remove default sheet
    default_sheet = wb.active
    if default_sheet is not None:
        wb.remove(default_sheet)

    for title, rows in sheets_data.items():
        ws = wb.create_sheet(title=title)
        for r in rows:
            ws.append(r)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_convert_xlsx_to_pdf_basic():
    data = {
        "Doanh thu": [
            ["STT", "Dự án", "Doanh thu (VNĐ)", "Trạng thái"],
            [1, "Hệ thống RAG Doanh nghiệp", 350000000, "Hoàn thành"],
            [2, "Tối ưu hóa Ingestion", 120000000, "Đang xử lý"],
        ]
    }
    xlsx_bytes = _make_workbook_bytes(data)
    pdf_bytes = convert_xlsx_to_pdf(xlsx_bytes)

    assert isinstance(pdf_bytes, bytes)
    assert len(pdf_bytes) > 0
    assert pdf_bytes.startswith(b"%PDF-")

    # Verify that PdfParser can parse the generated PDF and emit valid blocks
    parser = PdfParser()
    doc_ir = parser.parse(pdf_bytes)

    assert len(doc_ir.blocks) >= 2
    full_text = " ".join(b.text for b in doc_ir.blocks)
    assert "Doanh thu" in full_text
    assert "Hệ thống RAG Doanh nghiệp" in full_text
    assert "350000000" in full_text

    # Check locator format
    for b in doc_ir.blocks:
        assert b.locator["kind"] == "page"
        assert b.locator["page_start"] >= 1
        assert b.locator["page_end"] >= b.locator["page_start"]
        assert len(b.locator["bbox"]) == 4


def test_convert_xlsx_to_pdf_multi_sheet():
    data = {
        "Trang 1": [
            ["Mã", "Tên"],
            ["A1", "Sản phẩm 1"],
        ],
        "Trang 2": [
            ["Tiêu chí", "Đánh giá"],
            ["Bảo mật", "Rất tốt"],
        ],
    }
    xlsx_bytes = _make_workbook_bytes(data)
    pdf_bytes = convert_xlsx_to_pdf(xlsx_bytes)

    assert pdf_bytes.startswith(b"%PDF-")
    parser = PdfParser()
    doc_ir = parser.parse(pdf_bytes)

    full_text = " ".join(b.text for b in doc_ir.blocks)
    assert "Trang 1" in full_text or "Sản phẩm 1" in full_text
    assert "Trang 2" in full_text or "Bảo mật" in full_text


def test_convert_xlsx_to_pdf_empty_sheet():
    data = {
        "Trống": []
    }
    xlsx_bytes = _make_workbook_bytes(data)
    pdf_bytes = convert_xlsx_to_pdf(xlsx_bytes)
    assert pdf_bytes.startswith(b"%PDF-")


def test_convert_xlsx_to_pdf_multi_sheet_first_empty():
    """Verifies that if sheet 1 is empty, data on subsequent sheets is still extracted and rendered."""
    data = {
        "Trang Bìa Rỗng": [],
        "Thông số Kỹ thuật": [
            ["Mã linh kiện", "Mô tả", "Trạng thái"],
            ["MCU-01", "Bộ vi xử lý ARM Cortex-M4", "Hoạt động"],
            ["PWR-02", "Mạch nguồn xung 5V/2A", "Sẵn sàng"],
        ],
    }
    xlsx_bytes = _make_workbook_bytes(data)
    pdf_bytes = convert_xlsx_to_pdf(xlsx_bytes)

    assert pdf_bytes.startswith(b"%PDF-")
    parser = PdfParser()
    doc_ir = parser.parse(pdf_bytes)

    full_text = " ".join(b.text for b in doc_ir.blocks)
    assert "Thông số Kỹ thuật" in full_text or "MCU-01" in full_text
    assert "ARM Cortex-M4" in full_text


def test_convert_xlsx_to_pdf_data_types():
    """Verifies proper string formatting of dates, booleans, and floats."""
    import datetime

    data = {
        "Data Types": [
            ["Tên", "Ngày", "Số lượng", "Kích hoạt"],
            ["Test A", datetime.date(2026, 10, 16), 42.0, True],
            ["Test B", datetime.date(2026, 10, 17), 10.55, False],
        ]
    }
    xlsx_bytes = _make_workbook_bytes(data)
    pdf_bytes = convert_xlsx_to_pdf(xlsx_bytes)

    assert pdf_bytes.startswith(b"%PDF-")
    parser = PdfParser()
    doc_ir = parser.parse(pdf_bytes)

    full_text = " ".join(b.text for b in doc_ir.blocks)
    assert "Test A" in full_text
    assert "2026-10-16" in full_text
    assert "42" in full_text
    assert "TRUE" in full_text


def test_chunk_null_byte_sanitization():
    """Verifies that null bytes in text or metadata are stripped to prevent PostgreSQL UTF8 errors."""
    from ragapp.modules.ingestion.chunking.base import TextChunk
    from ragapp.modules.ingestion.pipeline import _resolve_placeholders

    chunk = TextChunk(
        index=0,
        text="Chức năng\x00\x00 quản trị \x00 an toàn",
        metadata={"section_path": ["Trang\x00 1"], "title": "Test\x00"},
    )
    resolved = _resolve_placeholders(chunk, "doc-123")
    assert "\x00" not in resolved.text
    assert resolved.text == "Chức năng quản trị  an toàn"
    assert "\x00" not in str(resolved.metadata)
    assert resolved.metadata["section_path"] == ["Trang 1"]
    assert resolved.metadata["title"] == "Test"


def test_convert_xlsx_to_pdf_gotenberg_success(monkeypatch):
    """Verifies that Gotenberg HTTP converter returns converted PDF bytes when successful."""
    from unittest.mock import MagicMock

    import httpx

    from ragapp.modules.ingestion.converters.excel_to_pdf import convert_xlsx_to_pdf_gotenberg

    mock_response = MagicMock(spec=httpx.Response)
    mock_response.status_code = 200
    mock_response.content = b"%PDF-1.4 mock gotenberg output"

    def mock_post(self, url, **kwargs):
        assert "/forms/libreoffice/convert" in url
        assert "files" in kwargs
        assert kwargs.get("data", {}).get("landscape") == "true"
        return mock_response

    monkeypatch.setattr(httpx.Client, "post", mock_post)
    result = convert_xlsx_to_pdf_gotenberg(b"dummy_xlsx_bytes", "http://gotenberg:3000")
    assert result == b"%PDF-1.4 mock gotenberg output"


def test_convert_xlsx_to_pdf_gotenberg_fallback_on_error(monkeypatch):
    """Verifies that Gotenberg returns None on connection or server error."""
    import httpx

    from ragapp.modules.ingestion.converters.excel_to_pdf import convert_xlsx_to_pdf_gotenberg

    def mock_post_error(self, url, **kwargs):
        raise httpx.ConnectError("Connection refused")

    monkeypatch.setattr(httpx.Client, "post", mock_post_error)
    result = convert_xlsx_to_pdf_gotenberg(b"dummy_xlsx_bytes", "http://gotenberg:3000")
    assert result is None


def test_prepare_xlsx_for_pdf_rendering():
    """Verifies that prepare_xlsx_for_pdf_rendering applies wrap_text, auto row heights, and page setup."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "DataSheet"
    ws.append(["ID", "Long Column", "Notes"])
    ws.append([1, "Dữ liệu văn bản dài cần được wrapline tự động xuống dòng không bị mất chữ", "Ghi chú"])
    ws.row_dimensions[1].height = 15  # Fixed height originally
    ws.print_area = "A1:C2"

    in_buf = io.BytesIO()
    wb.save(in_buf)

    out_bytes = prepare_xlsx_for_pdf_rendering(in_buf.getvalue())
    assert isinstance(out_bytes, bytes)
    assert len(out_bytes) > 0

    # Parse back the preprocessed workbook
    res_wb = openpyxl.load_workbook(io.BytesIO(out_bytes))
    res_ws = res_wb["DataSheet"]

    # Check wrap_text is True and vertical alignment is top
    assert res_ws["B2"].alignment.wrap_text is True
    assert res_ws["B2"].alignment.vertical == "top"

    # Check row height was reset to None for dynamic expansion
    assert res_ws.row_dimensions[1].height is None

    # Check page setup (Landscape, fitToWidth, fitToHeight is None, no print_area)
    assert res_ws.sheet_properties.pageSetUpPr.fitToPage is True
    assert res_ws.page_setup.fitToWidth == 1
    assert res_ws.page_setup.fitToHeight is None
    assert res_ws.page_setup.orientation == "landscape"
    assert str(res_ws.page_setup.paperSize) == str(res_ws.PAPERSIZE_A4)
    assert res_ws.page_margins.left == 0.25
    assert not res_ws.print_area


def test_prepare_xlsx_wide_sheet_chooses_a3():
    """Verifies that sheets with more than 14 columns automatically use A3 landscape."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "WideSpec"
    # Create 20 columns
    ws.append([f"Col_{i}" for i in range(1, 21)])
    ws.append([f"Val_{i}" for i in range(1, 21)])

    in_buf = io.BytesIO()
    wb.save(in_buf)

    out_bytes = prepare_xlsx_for_pdf_rendering(in_buf.getvalue())
    res_wb = openpyxl.load_workbook(io.BytesIO(out_bytes))
    res_ws = res_wb["WideSpec"]

    assert str(res_ws.page_setup.paperSize) == str(res_ws.PAPERSIZE_A3)
    assert res_ws.page_setup.fitToWidth == 1
    assert res_ws.page_setup.fitToHeight is None
    assert res_ws.page_setup.orientation == "landscape"




