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

import httpx
import openpyxl
import structlog
from openpyxl.styles import Alignment
from openpyxl.utils import get_column_letter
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
            env = os.environ.copy()
            # Set isolated HOME and user installation dir to prevent LibreOffice permission/lock conflicts
            env["HOME"] = tmp_dir
            cmd = [
                bin_name,
                "--headless",
                "--nologo",
                "--nofirststartwizard",
                f"-env:UserInstallation=file://{tmp_dir}/libreoffice_profile",
                "--convert-to",
                "pdf",
                "--outdir",
                tmp_dir,
                input_file,
            ]
            result = subprocess.run(cmd, env=env, capture_output=True, timeout=90, check=False)
            if result.returncode != 0:
                logger.warning(
                    "libreoffice_conversion_failed",
                    code=result.returncode,
                    stderr=result.stderr.decode(errors="ignore"),
                )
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
    if isinstance(val, bool):
        return "TRUE" if val else "FALSE"
    if isinstance(val, int):
        return str(val)
    if isinstance(val, float):
        # Format floats cleanly without unnecessary trailing decimals
        if val.is_integer():
            return str(int(val))
        return f"{val:.4f}".rstrip("0").rstrip(".")
    if hasattr(val, "strftime"):
        try:
            if hasattr(val, "hour") and (val.hour or val.minute or val.second):
                return val.strftime("%Y-%m-%d %H:%M:%S")
            return val.strftime("%Y-%m-%d")
        except Exception:
            return str(val).replace("\x00", "").strip()
    return str(val).replace("\x00", "").strip()


def _extract_worksheet_table(ws: Worksheet) -> list[list[str]]:
    """Extracts non-empty rows and columns from an openpyxl Worksheet.

    Uses iter_rows(values_only=True) to avoid relying on ws.max_row/max_column
    which can be None in various workbooks.
    """
    raw_rows: list[list[str]] = []
    try:
        for row in ws.iter_rows(values_only=True):
            raw_rows.append([_format_cell_value(val) for val in row])
    except Exception as exc:
        logger.warning(
            "failed_iterating_worksheet_rows",
            sheet=getattr(ws, "title", "unknown"),
            error=str(exc),
        )
        return []

    # Trim trailing completely empty rows
    while raw_rows and not any(cell for cell in raw_rows[-1]):
        raw_rows.pop()

    if not raw_rows:
        return []

    # Trim leading completely empty rows
    first_non_empty_idx = 0
    while first_non_empty_idx < len(raw_rows) and not any(cell for cell in raw_rows[first_non_empty_idx]):
        first_non_empty_idx += 1
    raw_rows = raw_rows[first_non_empty_idx:]

    if not raw_rows:
        return []

    # Normalize column lengths
    max_len = max(len(r) for r in raw_rows)
    if max_len == 0:
        return []

    padded_rows = [r + [""] * (max_len - len(r)) for r in raw_rows]

    # Identify non-empty columns
    col_has_data = [False] * max_len
    for row in padded_rows:
        for c_idx, cell in enumerate(row):
            if cell:
                col_has_data[c_idx] = True

    if not any(col_has_data):
        return []

    # Identify non-empty columns across all rows (stripping internal empty ghost columns)
    non_empty_col_indices = [idx for idx, has in enumerate(col_has_data) if has]
    if not non_empty_col_indices:
        return []

    cleaned_rows = [[row[idx] for idx in non_empty_col_indices] for row in padded_rows]
    return cleaned_rows


def convert_xlsx_to_pdf_reportlab(xlsx_bytes: bytes) -> bytes:
    """Renders Excel workbook to PDF using ReportLab with table grids and text wrapping."""
    font_name, bold_font_name = _init_unicode_fonts()

    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes), data_only=True)
    visible_sheets = [ws for ws in wb.worksheets if ws.sheet_state != "hidden"]
    if not visible_sheets:
        visible_sheets = wb.worksheets

    extracted_sheets: list[tuple[str, list[list[str]]]] = []
    for ws in visible_sheets:
        rows = _extract_worksheet_table(ws)
        if rows:
            extracted_sheets.append((ws.title, rows))

    if not extracted_sheets:
        first_title = visible_sheets[0].title if visible_sheets else "Sheet1"
        extracted_sheets.append((first_title, [["(Trang tính trống / Empty spreadsheet)"]]))

    # Determine maximum number of columns across sheets to choose page dimensions
    max_cols = max(len(rows[0]) for _, rows in extracted_sheets)

    # Spreadsheets are best rendered in Landscape orientation to prevent column clipping
    if max_cols > 14:
        page_size = landscape(A3)
    else:
        page_size = landscape(A4)

    page_width, _ = page_size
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
            story.append(
                Paragraph(
                    "(Không có dữ liệu trong trang tính này / No data in this sheet)", cell_style
                )
            )
            continue

        # Cap row count to prevent memory explosion if massive spreadsheet
        max_rows_limit = 1000
        render_rows = rows
        truncated_count = 0
        if len(rows) > max_rows_limit:
            render_rows = rows[:max_rows_limit]
            truncated_count = len(rows) - max_rows_limit

        num_cols = len(render_rows[0])
        # Compute column widths roughly proportional to max cell string length
        col_max_lens = [3] * num_cols
        for row in render_rows[:50]:  # Sample first 50 rows
            for c_i, cell in enumerate(row):
                col_max_lens[c_i] = max(col_max_lens[c_i], min(len(cell), 40))

        total_len = sum(col_max_lens)
        col_widths = [(col_l / total_len) * usable_width for col_l in col_max_lens]
        # Minimum column width to avoid severe squeeze
        min_width = max(24.0, min(40.0, usable_width / (num_cols * 1.2)))
        col_widths = [max(min_width, w) for w in col_widths]
        scale = usable_width / sum(col_widths)
        col_widths = [w * scale for w in col_widths]

        # Build table flowable
        table_data = []
        for r_i, row in enumerate(render_rows):
            row_cells = []
            is_header = r_i == 0
            curr_style = header_style if is_header else cell_style
            for cell_val in row:
                escaped = html.escape(cell_val).replace("\n", "<br/>")
                row_cells.append(Paragraph(escaped or "&nbsp;", curr_style))
            table_data.append(row_cells)

        if truncated_count > 0:
            notice_cells = [
                Paragraph(f"<i>... và {truncated_count} hàng khác đã được rút gọn</i>", cell_style)
            ] + [Paragraph("", cell_style)] * (num_cols - 1)
            table_data.append(notice_cells)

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


def convert_xlsx_to_pdf_gotenberg(
    xlsx_bytes: bytes, gotenberg_url: str, landscape: bool = True
) -> bytes | None:
    """Converts XLSX bytes to PDF bytes using Gotenberg HTTP API (stateless LibreOffice container)."""
    endpoint = f"{gotenberg_url.rstrip('/')}/forms/libreoffice/convert"
    try:
        with httpx.Client(timeout=60.0) as client:
            files = {
                "files": (
                    "document.xlsx",
                    xlsx_bytes,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            }
            data: dict[str, str] = {}
            if landscape:
                data["landscape"] = "true"
            response = client.post(endpoint, files=files, data=data)
            if response.status_code == 200 and response.content:
                return response.content
            logger.warning(
                "gotenberg_conversion_failed",
                status_code=response.status_code,
                text=response.text[:200],
            )
    except Exception as exc:
        logger.warning("gotenberg_connection_error", error=str(exc))
    return None


def prepare_xlsx_for_pdf_rendering(xlsx_bytes: bytes) -> bytes:
    """Preprocesses Excel workbook before PDF conversion:
    1. Enables text wrapping (wrap_text=True) on all non-empty cells with top vertical alignment.
    2. Resets fixed row heights to None so LibreOffice/Calc auto-fits row height to content without clipping.
    3. Preserves author's custom column widths or calculates clean proportional widths for unstyled columns.
    4. Sets page layout to Landscape (orientation="landscape") and Fit-To-Width (fitToWidth=1, fitToHeight=None).
       Omitting fitToHeight allows LibreOffice Calc to flow rows downward across pages naturally without zero-height rejection.
    5. Dynamically chooses A3 Landscape for wide spreadsheets (> 14 columns, such as UI unit specs) and A4 Landscape otherwise.
    6. Sets narrow print margins (0.25 inch) for maximum horizontal printable area.
    7. Clears legacy manual print areas and page breaks that create empty or orphaned pages.
    """
    try:
        wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes))
        for sheet in wb.worksheets:
            max_cols = sheet.max_column or 1

            # Configure page setup to Landscape and fit all columns across the page width
            sheet.sheet_properties.pageSetUpPr.fitToPage = True
            sheet.page_setup.fitToWidth = 1
            sheet.page_setup.fitToHeight = None  # Omit from OpenXML so LibreOffice Calc allows natural vertical flow without zero-height rejection
            sheet.page_setup.scale = None
            sheet.page_setup.orientation = "landscape"
            # Use A3 Landscape for wide spreadsheets (> 14 columns) to ensure crystal clear readability
            sheet.page_setup.paperSize = sheet.PAPERSIZE_A3 if max_cols > 14 else sheet.PAPERSIZE_A4

            # Narrow margins (0.25 inch left/right, 0.35 inch top/bottom) for maximum printable area
            sheet.page_margins.left = 0.25
            sheet.page_margins.right = 0.25
            sheet.page_margins.top = 0.35
            sheet.page_margins.bottom = 0.35

            # Clear legacy manual print areas and page breaks that create fragmented/empty pages
            sheet.print_area = None
            if hasattr(sheet, "row_breaks") and hasattr(sheet.row_breaks, "brk"):
                sheet.row_breaks.brk = []
            if hasattr(sheet, "col_breaks") and hasattr(sheet.col_breaks, "brk"):
                sheet.col_breaks.brk = []

            col_widths: dict[str, int] = {}
            for row in sheet.iter_rows():
                # Allow row height to expand dynamically for multi-line wrapped text
                if row:
                    sheet.row_dimensions[row[0].row].height = None
                for cell in row:
                    if cell.value is not None:
                        orig_align = cell.alignment
                        cell.alignment = Alignment(
                            horizontal=orig_align.horizontal if orig_align else None,
                            vertical="top",
                            wrap_text=True,
                        )
                        val_str = str(cell.value)
                        lines = val_str.split("\n")
                        longest_line = max(len(ln) for ln in lines) if lines else len(val_str)
                        col_letter = get_column_letter(cell.column)
                        col_widths[col_letter] = max(
                            col_widths.get(col_letter, 8), min(longest_line + 2, 45)
                        )

            # Only set column width if author didn't define a custom width
            for col_letter, width in col_widths.items():
                dim = sheet.column_dimensions.get(col_letter)
                if dim is None or not getattr(dim, "customWidth", False):
                    sheet.column_dimensions[col_letter].width = max(8, width)

        buffer = io.BytesIO()
        wb.save(buffer)
        return buffer.getvalue()
    except Exception as exc:
        logger.warning("prepare_xlsx_preprocessing_failed", error=str(exc))
        return xlsx_bytes


def convert_xlsx_to_pdf(xlsx_bytes: bytes) -> bytes:
    """Converts XLSX bytes to PDF bytes using Gotenberg microservice, LibreOffice, or ReportLab fallback."""
    from ragapp.core.config import get_settings

    # Preprocess workbook to ensure wrap_text=True, auto row heights, and clean print layout
    prepared_bytes = prepare_xlsx_for_pdf_rendering(xlsx_bytes)

    settings = get_settings()
    # 1. Try Gotenberg microservice if configured
    if settings.gotenberg_url:
        pdf = convert_xlsx_to_pdf_gotenberg(prepared_bytes, settings.gotenberg_url)
        if pdf:
            return pdf

    # 2. Try local LibreOffice headless CLI
    pdf = convert_xlsx_to_pdf_libreoffice(prepared_bytes)
    if pdf:
        return pdf

    # 3. Fall back to pure-Python ReportLab
    return convert_xlsx_to_pdf_reportlab(prepared_bytes)
