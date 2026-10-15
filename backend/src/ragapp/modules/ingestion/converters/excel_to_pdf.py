"""Excel to PDF conversion module.

Converts XLSX / XLS spreadsheet workbooks into standardized PDF documents.
Primary engine: Headless LibreOffice / soffice CLI if present in PATH.
Secondary engine: Pure-Python ReportLab + openpyxl renderer with full Unicode
and Vietnamese diacritics support.
"""

from __future__ import annotations

import html
import io
import os
import shutil
import subprocess
import tempfile
from typing import Any

import openpyxl
import structlog
from openpyxl.worksheet.worksheet import Worksheet
from reportlab.lib import colors
from reportlab.lib.pagesizes import A3, A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

logger = structlog.get_logger(__name__)

# Register a Unicode font if available
_UNICODE_FONT_NAME = "Helvetica"
_UNICODE_BOLD_FONT_NAME = "Helvetica-Bold"

_FONT_CANDIDATES = [
    # Linux / Debian / Docker
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
    ("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"),
    # macOS
    ("/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
    ("/Library/Fonts/Arial.ttf", "/Library/Fonts/Arial Bold.ttf"),
]


def _init_unicode_fonts() -> tuple[str, str]:
    global _UNICODE_FONT_NAME, _UNICODE_BOLD_FONT_NAME
    if _UNICODE_FONT_NAME != "Helvetica":
        return _UNICODE_FONT_NAME, _UNICODE_BOLD_FONT_NAME

    for reg_path, bold_path in _FONT_CANDIDATES:
        if os.path.exists(reg_path):
            try:
                pdfmetrics.registerFont(TTFont("CustomUnicodeSans", reg_path))
                if os.path.exists(bold_path):
                    pdfmetrics.registerFont(TTFont("CustomUnicodeSansBold", bold_path))
                    _UNICODE_BOLD_FONT_NAME = "CustomUnicodeSansBold"
                else:
                    _UNICODE_BOLD_FONT_NAME = "CustomUnicodeSans"
                _UNICODE_FONT_NAME = "CustomUnicodeSans"
                logger.info("registered_unicode_font", font_path=reg_path)
                break
            except Exception as exc:
                logger.warning("failed_register_font", font_path=reg_path, error=str(exc))

    return _UNICODE_FONT_NAME, _UNICODE_BOLD_FONT_NAME


def convert_xlsx_to_pdf_libreoffice(xlsx_bytes: bytes) -> bytes | None:
    """Attempts conversion using headless LibreOffice or soffice if available."""
    bin_name = shutil.which("libreoffice") or shutil.which("soffice")
    if not bin_name:
        return None

    with tempfile.TemporaryDirectory() as tmp_dir:
        input_file = os.path.join(tmp_dir, "input.xlsx")
        with open(input_file, "wb") as f:
            f.write(xlsx_bytes)

        try:
            cmd = [
                bin_name,
                "--headless",
                "--convert-to",
                "pdf",
                "--outdir",
                tmp_dir,
                input_file,
            ]
            result = subprocess.run(cmd, capture_output=True, timeout=60, check=False)
            if result.returncode != 0:
                logger.warning("libreoffice_conversion_failed", code=result.returncode, stderr=result.stderr.decode(errors="ignore"))
                return None

            output_file = os.path.join(tmp_dir, "input.pdf")
            if os.path.exists(output_file) and os.path.getsize(output_file) > 0:
                with open(output_file, "rb") as f:
                    return f.read()
        except Exception as exc:
            logger.warning("libreoffice_execution_error", error=str(exc))

    return None


def _format_cell_value(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, float):
        # Format floats cleanly without unnecessary trailing decimals
        if val.is_integer():
            return str(int(val))
        return f"{val:.4f}".rstrip("0").rstrip(".")
    return str(val).strip()


def _extract_worksheet_table(ws: Worksheet) -> list[list[str]]:
    """Extracts non-empty rows and columns from an openpyxl Worksheet."""
    max_row = ws.max_row or 0
    max_col = ws.max_column or 0
    if max_row == 0 or max_col == 0:
        return []

    # Read all raw cells
    raw_rows: list[list[str]] = []
    for r in range(1, max_row + 1):
        row_vals = [_format_cell_value(ws.cell(row=r, column=c).value) for c in range(1, max_col + 1)]
        raw_rows.append(row_vals)

    # Trim trailing completely empty rows
    while raw_rows and not any(raw_rows[-1]):
        raw_rows.pop()

    if not raw_rows:
        return []

    # Trim leading completely empty rows
    first_non_empty_idx = 0
    while first_non_empty_idx < len(raw_rows) and not any(raw_rows[first_non_empty_idx]):
        first_non_empty_idx += 1
    raw_rows = raw_rows[first_non_empty_idx:]

    if not raw_rows:
        return []

    # Identify non-empty columns
    num_cols = len(raw_rows[0])
    col_has_data = [False] * num_cols
    for row in raw_rows:
        for c_idx, cell in enumerate(row):
            if cell:
                col_has_data[c_idx] = True

    if not any(col_has_data):
        return []

    # Filter columns to only those with data or bounded between data columns
    first_col = next(i for i, has in enumerate(col_has_data) if has)
    last_col = len(col_has_data) - 1 - next(i for i, has in enumerate(reversed(col_has_data)) if has)

    cleaned_rows = [row[first_col : last_col + 1] for row in raw_rows]
    return cleaned_rows


def convert_xlsx_to_pdf_reportlab(xlsx_bytes: bytes) -> bytes:
    """Renders Excel workbook to PDF using ReportLab with table grids and text wrapping."""
    font_name, bold_font_name = _init_unicode_fonts()

    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes), data_only=True, read_only=True)
    visible_sheets = [ws for ws in wb.worksheets if ws.sheet_state != "hidden"]
    if not visible_sheets:
        visible_sheets = wb.worksheets

    # Determine maximum number of columns across sheets to choose page dimensions
    max_cols = 1
    extracted_sheets: list[tuple[str, list[list[str]]]] = []
    for ws in visible_sheets:
        rows = _extract_worksheet_table(ws)
        if rows:
            max_cols = max(max_cols, len(rows[0]))
            extracted_sheets.append((ws.title, rows))

    if not extracted_sheets:
        # Create a single placeholder page if workbook is entirely empty
        extracted_sheets.append(("Sheet1", [["(Empty spreadsheet)"]]))

    # Select page geometry based on column density
    if max_cols > 12:
        page_size = landscape(A3)
        page_width, page_height = page_size
    elif max_cols > 6:
        page_size = landscape(A4)
        page_width, page_height = page_size
    else:
        page_size = A4
        page_width, page_height = page_size

    left_margin = 24
    right_margin = 24
    top_margin = 24
    bottomMargin = 24
    usable_width = page_width - left_margin - right_margin

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=page_size,
        leftMargin=left_margin,
        rightMargin=right_margin,
        topMargin=top_margin,
        bottomMargin=bottomMargin,
    )

    base_styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "SheetTitle",
        parent=base_styles["Heading2"],
        fontName=bold_font_name,
        fontSize=12,
        leading=15,
        textColor=colors.HexColor("#1A202C"),
        spaceAfter=8,
    )
    header_style = ParagraphStyle(
        "TableHeader",
        parent=base_styles["Normal"],
        fontName=bold_font_name,
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#0F172A"),
    )
    cell_style = ParagraphStyle(
        "TableCell",
        parent=base_styles["Normal"],
        fontName=font_name,
        fontSize=8,
        leading=10.5,
        textColor=colors.HexColor("#1E293B"),
    )

    story = []

    for sheet_idx, (sheet_title, rows) in enumerate(extracted_sheets):
        if sheet_idx > 0:
            story.append(PageBreak())

        # Sheet Header
        escaped_title = html.escape(sheet_title)
        story.append(Paragraph(f"<b>Sheet: {escaped_title}</b>", title_style))
        story.append(Spacer(1, 4))

        if not rows:
            story.append(Paragraph("(No data in this sheet)", cell_style))
            continue

        num_cols = len(rows[0])
        # Compute column widths roughly proportional to max cell string length
        col_max_lens = [3] * num_cols
        for row in rows[:50]:  # Sample first 50 rows
            for c_i, cell in enumerate(row):
                col_max_lens[c_i] = max(col_max_lens[c_i], min(len(cell), 40))

        total_len = sum(col_max_lens)
        col_widths = [(col_l / total_len) * usable_width for col_l in col_max_lens]
        # Minimum column width to avoid severe squeeze
        min_width = 30.0
        col_widths = [max(min_width, w) for w in col_widths]
        scale = usable_width / sum(col_widths)
        col_widths = [w * scale for w in col_widths]

        # Build table flowable
        table_data = []
        for r_i, row in enumerate(rows):
            row_cells = []
            is_header = r_i == 0
            curr_style = header_style if is_header else cell_style
            for cell_val in row:
                escaped = html.escape(cell_val).replace("\n", "<br/>")
                row_cells.append(Paragraph(escaped, curr_style))
            table_data.append(row_cells)

        t = Table(table_data, colWidths=col_widths, repeatRows=1)
        t.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F1F5F9")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
                    ("ALIGN", (0, 0), (-1, -1), "LEFT"),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                    ("TOPPADDING", (0, 0), (-1, -1), 3),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ]
            )
        )
        story.append(t)

    doc.build(story)
    return buffer.getvalue()


def convert_xlsx_to_pdf(xlsx_bytes: bytes) -> bytes:
    """Converts XLSX bytes to PDF bytes using LibreOffice if available, or ReportLab fallback."""
    # 1. Try LibreOffice headless
    pdf = convert_xlsx_to_pdf_libreoffice(xlsx_bytes)
    if pdf:
        return pdf

    # 2. Fall back to ReportLab
    return convert_xlsx_to_pdf_reportlab(xlsx_bytes)
