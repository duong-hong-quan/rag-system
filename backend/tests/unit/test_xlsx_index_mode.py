import io

import openpyxl
import pytest

from ragapp.core.config import get_settings
from ragapp.modules.ingestion import pipeline


@pytest.fixture
def mode(monkeypatch: pytest.MonkeyPatch):
    def set_mode(value: str) -> None:
        monkeypatch.setenv("RAGAPP_XLSX_INDEX_MODE", value)
        get_settings.cache_clear()

    yield set_mode
    get_settings.cache_clear()


def _xlsx() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "SCREEN-007"
    ws.append(["Item", "Rule"])
    ws.append(["Upload", "Tối đa 3 file cho mỗi order"])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_native_mode_keeps_sheet_structure(mode) -> None:
    mode("native")
    parsed = pipeline._parse_xlsx_for_index(_xlsx(), b"unused-pdf")
    assert "SCREEN-007" in parsed.text
    assert parsed.blocks
    assert pipeline._chunk_format("xlsx") == "xlsx"


def test_pdf_mode_parses_the_rendered_pdf(mode, monkeypatch: pytest.MonkeyPatch) -> None:
    mode("pdf")
    seen: dict[str, str] = {}

    class FakeParser:
        def parse(self, data: bytes):
            seen["bytes"] = data.decode()
            return "parsed-pdf"

    monkeypatch.setattr(pipeline, "get_parser", lambda fmt: FakeParser() if fmt == "pdf" else None)
    assert pipeline._parse_xlsx_for_index(b"xlsx", b"rendered-pdf") == "parsed-pdf"
    assert seen["bytes"] == "rendered-pdf"
    assert pipeline._chunk_format("xlsx") == "pdf"
    assert pipeline._chunk_format("docx") == "docx"
