import io

import openpyxl
import pytest

from ragapp.modules.ingestion.parsers.registry import detect_format, get_parser
from ragapp.modules.ingestion.parsers.xlsx_parser import XlsxParser


def test_xlsx_parser():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Project Spec"
    ws.append(["Item ID", "Description", "Standard Code"])
    ws.append(["101", "Concrete Foundation Grade 30", "BS8110"])
    ws.append(["102", "Structural Steel Beam Beam 250", "EN10025"])

    buffer = io.BytesIO()
    wb.save(buffer)
    file_bytes = buffer.getvalue()

    parser = XlsxParser()
    parsed_doc = parser.parse(file_bytes)

    assert "Sheet: Project Spec" in parsed_doc.text
    assert "Concrete Foundation Grade 30" in parsed_doc.text
    assert "BS8110" in parsed_doc.text
    assert parsed_doc.raw_metadata["sheets"] == ["Project Spec"]


def test_xlsx_registry_detection():
    assert detect_format("sample_budget.xlsx") == "xlsx"
    # Legacy binary .xls cannot be read by openpyxl: reject it up front.
    with pytest.raises(ValueError):
        detect_format("data.xls")
    parser = get_parser("xlsx")
    assert isinstance(parser, XlsxParser)


def test_xlsx_parser_clean_types():
    from datetime import datetime
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Q&A"
    ws.append(["STT", "Status", "Date", "Assignee", "Question"])
    ws.append([1.0, "Answered", datetime(2024, 4, 22, 0, 0, 0), "Quang", "How order splitting works?"])

    buffer = io.BytesIO()
    wb.save(buffer)
    file_bytes = buffer.getvalue()

    parser = XlsxParser()
    parsed_doc = parser.parse(file_bytes)
    assert "| 1 | Answered | 2024-04-22 | Quang | How order splitting works? |" in parsed_doc.text


def test_xlsx_parser_spec_layout():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "SCREEN-000"

    # Row 1: Metadata card
    ws.cell(1, 1).value = "Test Specification"
    ws.cell(1, 5).value = "Project name:"
    ws.cell(1, 6).value = "OPEN EX: Material Order System"
    ws.cell(1, 9).value = "Screen name:"
    ws.cell(1, 10).value = "Login"

    # Row 4: Section title
    ws.cell(4, 8).value = "1. Mô tả màn hình"

    # Row 5: Table header
    headers = ["No", "Name", "Type", "Check", "Default", "Next action", "Mô tả", "Note"]
    for i, h in enumerate(headers, start=8):
        ws.cell(5, i).value = h

    # Row 6: First UI element
    row_data = ["1", "Email", "Input Field", "Bắt buộc", "Placeholder: Email", "", "Nhập email", ""]
    for i, val in enumerate(row_data, start=8):
        ws.cell(6, i).value = val

    buffer = io.BytesIO()
    wb.save(buffer)

    parser = XlsxParser()
    parsed_doc = parser.parse(buffer.getvalue())

    # Metadata blockquote
    assert "**Project name**: OPEN EX: Material Order System" in parsed_doc.text
    assert "**Screen name**: Login" in parsed_doc.text
    # Section title
    assert "#### 1. Mô tả màn hình" in parsed_doc.text
    # Table without 7 prepended empty columns
    assert "| No | Name | Type | Check | Default | Next action | Mô tả | Note |" in parsed_doc.text
    assert "| 1 | Email | Input Field | Bắt buộc | Placeholder: Email |  | Nhập email |  |" in parsed_doc.text


def test_xlsx_parser_testcase_layout():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "TC_Login"

    # Row 1: Single cell title banner
    ws.cell(1, 1).value = "[OPEN EX MOS] Test Case Login"

    # Row 2: Table header
    headers = ["No", "Function", "Test Scenario", "Steps", "Expected", "Date", "Status"]
    for i, h in enumerate(headers, start=1):
        ws.cell(2, i).value = h

    # Row 3: Test case row
    row_vals = [
        "1",
        "Save Login",
        "Kiểm tra lưu trạng thái đăng nhập",
        "1. Nhập email 2. Nhập pw",
        "Hiển thị màn hình Home",
        "2024-03-22",
        "OK",
    ]
    for i, v in enumerate(row_vals, start=1):
        ws.cell(3, i).value = v

    buffer = io.BytesIO()
    wb.save(buffer)

    parser = XlsxParser()
    parsed_doc = parser.parse(buffer.getvalue())

    assert "### Sheet: TC_Login" in parsed_doc.text
    assert "#### [OPEN EX MOS] Test Case Login" in parsed_doc.text
    assert "| No | Function | Test Scenario | Steps | Expected | Date | Status |" in parsed_doc.text
    assert "| 1 | Save Login | Kiểm tra lưu trạng thái đăng nhập | 1. Nhập email 2. Nhập pw | Hiển thị màn hình Home | 2024-03-22 | OK |" in parsed_doc.text


def test_xlsx_parser_testcase_with_metadata_header():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "TC-004- Quản lý Order"

    # Row 1: Top metadata card with project name & screen name
    ws.cell(1, 1).value = "Testcase name:"
    ws.cell(1, 2).value = "TC-004"
    ws.cell(1, 3).value = "Project name:"
    ws.cell(1, 4).value = "OPEN EX: Material Order System"
    ws.cell(1, 5).value = "Screen name:"
    ws.cell(1, 6).value = "SCREEN-003"

    # Row 2: Summary header
    for i, h in enumerate(["Total", "OK", "NG", "N/A", "SKIP"], start=1):
        ws.cell(2, i).value = h
    # Row 3: Summary data
    for i, v in enumerate(["Self-Test", 62, 51, 0, 5], start=1):
        ws.cell(3, i).value = v

    # Row 4: Test case header (9 columns, non-standard names)
    tc_headers = [
        "ID",
        "Category",
        "Testcase",
        "Condition",
        "Steps",
        "Expected result",
        "Bug reference",
        "Test result",
        "Explanation",
    ]
    for i, h in enumerate(tc_headers, start=1):
        ws.cell(4, i).value = h

    # Row 5: Test case data
    tc_data = [
        "UI",
        "Kiểm tra Bố cục",
        "Layout giống design?",
        "Màn hình Quản lý order",
        "1. Kiểm tra layout",
        "Mapping design",
        "-",
        "OK",
        "-",
    ]
    for i, v in enumerate(tc_data, start=1):
        ws.cell(5, i).value = v

    buffer = io.BytesIO()
    wb.save(buffer)

    parser = XlsxParser()
    parsed_doc = parser.parse(buffer.getvalue())

    assert "### Sheet: TC-004- Quản lý Order" in parsed_doc.text
    assert "**Project name**: OPEN EX: Material Order System" in parsed_doc.text
    assert "| Total | OK | NG | N/A | SKIP |" in parsed_doc.text
    assert "| ID | Category | Testcase | Condition | Steps | Expected result | Bug reference | Test result | Explanation |" in parsed_doc.text
    assert "| UI | Kiểm tra Bố cục | Layout giống design? | Màn hình Quản lý order | 1. Kiểm tra layout | Mapping design | - | OK | - |" in parsed_doc.text
    # Ensure rows are not dumped with '> '
    assert "\n> UI |" not in parsed_doc.text

