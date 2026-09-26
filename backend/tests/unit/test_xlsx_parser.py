import io

import openpyxl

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
    assert detect_format("data.xls") == "xlsx"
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

