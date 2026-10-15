import io

import openpyxl

from ragapp.modules.ingestion.converters.excel_to_pdf import convert_xlsx_to_pdf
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
