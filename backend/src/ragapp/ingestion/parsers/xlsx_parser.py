import io
import re
import xml.etree.ElementTree as ET
import zipfile
from datetime import date, datetime
from typing import Any

import openpyxl

from ragapp.ingestion.parsers.base import ParsedDocument
from ragapp.modules.citations.locator import column_letter


def _clean_cell_value(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, float):
        if val.is_integer():
            return str(int(val))
    if isinstance(val, (datetime, date)):
        return val.strftime("%Y-%m-%d")
    s = str(val).strip()
    s = re.sub(r"(\d{4}-\d{2}-\d{2})\s+00:00:00", r"\1", s)
    return s.replace("|", "-").replace("\n", " ").strip()


def _slugify(name: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9_\-]+", "_", name).strip("_")
    return s[:30] if s else "img"


def _format_markdown_table(rows: list[list[str]]) -> str:
    if not rows:
        return ""
    header = rows[0]
    num_cols = len(header)
    lines = ["| " + " | ".join(header) + " |"]
    lines.append("| " + " | ".join(["---"] * num_cols) + " |")
    for r in rows[1:]:
        padded = r + [""] * (num_cols - len(r))
        lines.append("| " + " | ".join(padded[:num_cols]) + " |")
    return "\n".join(lines)


class XlsxParser:
    def _extract_media(
        self, file_bytes: bytes
    ) -> tuple[dict[str, list[dict[str, Any]]], list[tuple[str, bytes, str]]]:
        sheet_images: dict[str, list[dict[str, Any]]] = {}
        all_media_files: list[tuple[str, bytes, str]] = []
        try:
            with zipfile.ZipFile(io.BytesIO(file_bytes)) as z:
                namelist = set(z.namelist())
                if "xl/workbook.xml" not in namelist or "xl/_rels/workbook.xml.rels" not in namelist:
                    return sheet_images, all_media_files

                wb_xml = ET.fromstring(z.read("xl/workbook.xml"))
                wb_rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))

                ns_wb = {"ns": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
                rel_map = {
                    r.attrib["Id"]: r.attrib["Target"]
                    for r in wb_rels.findall(
                        "{http://schemas.openxmlformats.org/package/2006/relationships}Relationship"
                    )
                    if "Id" in r.attrib and "Target" in r.attrib
                }

                for sheet_elem in wb_xml.findall(".//ns:sheet", ns_wb):
                    sheet_name = sheet_elem.attrib.get("name", "")
                    rid = sheet_elem.attrib.get(
                        "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
                    )
                    target = rel_map.get(rid or "", "")
                    if not target:
                        continue
                    sheet_fname = target.split("/")[-1]
                    sheet_rel_path = f"xl/worksheets/_rels/{sheet_fname}.rels"
                    if sheet_rel_path not in namelist:
                        continue

                    s_rels = ET.fromstring(z.read(sheet_rel_path))
                    drawing_target = None
                    for r in s_rels.findall(
                        "{http://schemas.openxmlformats.org/package/2006/relationships}Relationship"
                    ):
                        rel_type = r.attrib.get("Type", "")
                        if "drawing" in rel_type and "vmlDrawing" not in rel_type:
                            drawing_target = r.attrib["Target"].replace("../", "xl/")
                            break

                    if not drawing_target or drawing_target not in namelist:
                        continue

                    d_rels_path = drawing_target.replace("drawings/", "drawings/_rels/") + ".rels"
                    img_targets: dict[str, str] = {}
                    if d_rels_path in namelist:
                        d_rels = ET.fromstring(z.read(d_rels_path))
                        for r in d_rels.findall(
                            "{http://schemas.openxmlformats.org/package/2006/relationships}Relationship"
                        ):
                            img_targets[r.attrib["Id"]] = r.attrib["Target"].replace("../", "xl/")

                    draw_xml = ET.fromstring(z.read(drawing_target))
                    sheet_img_list: list[dict[str, Any]] = []
                    img_counter = 1

                    for anchor in draw_xml:
                        col_val, row_val = 0, 0
                        for c in anchor.iter():
                            if c.tag.endswith("from"):
                                ce = c.find(
                                    "{http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing}col"
                                )
                                re_ = c.find(
                                    "{http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing}row"
                                )
                                if ce is not None and ce.text:
                                    col_val = int(ce.text)
                                if re_ is not None and re_.text:
                                    row_val = int(re_.text)
                            if c.tag.endswith("blip"):
                                embed_id = c.attrib.get(
                                    "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed"
                                )
                                img_path = img_targets.get(embed_id or "")
                                if img_path and img_path in namelist:
                                    img_data = z.read(img_path)
                                    ext = (
                                        img_path.split(".")[-1].lower()
                                        if "." in img_path
                                        else "png"
                                    )
                                    mime = "image/png" if ext == "png" else f"image/{ext}"
                                    slug = _slugify(sheet_name)
                                    media_name = f"{slug}_img{img_counter}.{ext}"
                                    img_counter += 1

                                    sheet_img_list.append(
                                        {
                                            "media_name": media_name,
                                            "row": row_val,
                                            "col": col_val,
                                            "alt": f"{sheet_name} - Hình ảnh {img_counter - 1}",
                                        }
                                    )
                                    all_media_files.append((media_name, img_data, mime))
                    if sheet_img_list:
                        sheet_images[sheet_name] = sheet_img_list
        except Exception:
            pass
        return sheet_images, all_media_files

    def parse(self, file_bytes: bytes) -> ParsedDocument:
        sheet_images, all_media_files = self._extract_media(file_bytes)
        wb = openpyxl.load_workbook(filename=io.BytesIO(file_bytes), data_only=True)
        sheets_text: list[str] = []

        header_keywords = [
            "no",
            "stt",
            "name",
            "tên",
            "type",
            "loại",
            "check",
            "default",
            "next action",
            "mô tả",
            "description",
            "note",
            "ghi chú",
            "status",
            "trạng thái",
            "item id",
            "screen name",
            "màn hình",
        ]
        meta_keywords = [
            "project name:",
            "screen name:",
            "created by:",
            "created date:",
            "update by:",
            "update date:",
            "sample:",
            "tên dự án:",
            "tên màn hình:",
        ]

        for sheet_name in wb.sheetnames:
            sheet = wb[sheet_name]
            images = sheet_images.get(sheet_name, [])

            row_cells: dict[int, dict[int, str]] = {}
            for r in range(1, sheet.max_row + 1):
                vals: dict[int, str] = {}
                for c in range(1, sheet.max_column + 1):
                    v = sheet.cell(r, c).value
                    if v is not None and str(v).strip():
                        vals[c] = _clean_cell_value(v)
                if vals:
                    row_cells[r] = vals

            if not row_cells and not images:
                continue

            lines: list[str] = [f"### Sheet: {sheet_name}"]

            if not row_cells and images:
                lines.append("#### Giao diện & Mockup")
                for img in images:
                    lines.append(
                        f"![{img['alt']}](/api/documents/__DOCUMENT_ID__/media/{img['media_name']})"
                    )
                sheets_text.append("\n".join(lines))
                continue

            # Check if this sheet is a spec sheet with top metadata cards
            is_spec_sheet = False
            for r in sorted(row_cells.keys())[:5]:
                r_text = " ".join(row_cells[r].values()).lower()
                if any(kw in r_text for kw in meta_keywords):
                    is_spec_sheet = True
                    break

            if is_spec_sheet:
                meta_lines: list[str] = []
                data_start_row = 1
                for r in sorted(row_cells.keys()):
                    r_dict = row_cells[r]
                    r_text_lower = " ".join(r_dict.values()).lower()
                    if any(kw in r_text_lower for kw in meta_keywords):
                        pairs: list[str] = []
                        cols_sorted = sorted(r_dict.keys())
                        idx = 0
                        while idx < len(cols_sorted):
                            c = cols_sorted[idx]
                            val = r_dict[c]
                            if any(val.lower().startswith(kw) for kw in meta_keywords) or val.endswith(":"):
                                if idx + 1 < len(cols_sorted) and cols_sorted[idx + 1] - c <= 4:
                                    next_val = r_dict[cols_sorted[idx + 1]]
                                    pairs.append(f"**{val.rstrip(':')}**: {next_val}")
                                    idx += 2
                                    continue
                                else:
                                    pairs.append(f"**{val}**")
                            else:
                                pairs.append(val)
                            idx += 1
                        if pairs:
                            meta_lines.append("> " + " | ".join(pairs))
                        data_start_row = r + 1
                    elif r <= 3 and len(r_dict) <= 2 and ("specification" in r_text_lower or "http" in r_text_lower):
                        meta_lines.append("> " + " ".join(r_dict.values()))
                        data_start_row = r + 1
                    else:
                        break

                if meta_lines:
                    lines.extend(meta_lines)
                    lines.append("")

                if images:
                    lines.append("#### Giao diện & Mockup")
                    for img in images:
                        lines.append(
                            f"![{img['alt']}](/api/documents/__DOCUMENT_ID__/media/{img['media_name']})"
                        )
                    lines.append("")

                remaining_rows = [r for r in sorted(row_cells.keys()) if r >= data_start_row]
                curr_table_rows: list[list[str]] = []
                curr_cols: list[int] = []

                for r in remaining_rows:
                    row_dict = row_cells[r]
                    row_cols = sorted(row_dict.keys())
                    row_vals = [row_dict[c] for c in row_cols]

                    # Check for section header (e.g. '1. Mô tả màn hình', '2. Action')
                    is_section = len(row_dict) <= 2 and bool(re.match(r"^\d+[\.\)]\s+", row_vals[0]))
                    if is_section:
                        if curr_table_rows:
                            lines.append(_format_markdown_table(curr_table_rows))
                            lines.append("")
                            curr_table_rows = []
                            curr_cols = []
                        lines.append(f"#### {row_vals[0]}")
                        continue

                    # Check for explicit table header by keywords
                    is_table_hdr = (
                        sum(1 for kw in header_keywords if any(kw == w.lower().strip() for w in row_vals))
                        >= 2
                    )
                    if is_table_hdr:
                        if curr_table_rows:
                            lines.append(_format_markdown_table(curr_table_rows))
                            lines.append("")
                            curr_table_rows = []
                        curr_cols = row_cols
                        curr_table_rows.append([row_dict.get(c, "") for c in curr_cols])
                        continue

                    if not curr_table_rows and len(row_dict) >= 2:
                        # Start table if row has multiple columns even if no keywords matched
                        curr_cols = row_cols
                        curr_table_rows.append([row_dict.get(c, "") for c in curr_cols])
                        continue

                    if curr_table_rows and curr_cols:
                        # If row column count changed significantly, flush previous table and start next
                        if abs(len(row_cols) - len(curr_cols)) >= 3 and len(row_cols) >= 2:
                            lines.append(_format_markdown_table(curr_table_rows))
                            lines.append("")
                            curr_table_rows = []
                            curr_cols = row_cols
                            curr_table_rows.append([row_dict.get(c, "") for c in curr_cols])
                        else:
                            curr_table_rows.append([row_dict.get(c, "") for c in curr_cols])
                    else:
                        if len(row_vals) == 1:
                            lines.append(f"#### {row_vals[0]}")
                        else:
                            lines.append("> " + " | ".join(row_vals))

                if curr_table_rows:
                    lines.append(_format_markdown_table(curr_table_rows))

            else:
                # Standard spreadsheet layout
                if images:
                    lines.append("#### Giao diện & Mockup")
                    for img in images:
                        lines.append(
                            f"![{img['alt']}](/api/documents/__DOCUMENT_ID__/media/{img['media_name']})"
                        )
                    lines.append("")

                # Convert row_cells to table
                rows_data: list[list[str]] = []
                sorted_r = sorted(row_cells.keys())
                min_c = 1
                if sorted_r:
                    min_c = min(min(row_cells[r].keys()) for r in sorted_r)
                    max_c = max(max(row_cells[r].keys()) for r in sorted_r)
                    for r in sorted_r:
                        r_vals = [row_cells[r].get(c, "") for c in range(min_c, max_c + 1)]
                        while r_vals and not r_vals[-1]:
                            r_vals.pop()
                        if r_vals and any(v.strip() for v in r_vals):
                            rows_data.append(r_vals)

                if rows_data:
                    # Find the first row that acts as a multi-column header (length >= 2)
                    header_idx = 0
                    for idx, r_vals in enumerate(rows_data):
                        if len(r_vals) >= 2:
                            header_idx = idx
                            break

                    # Any single-cell or title rows before the main table are emitted cleanly as section titles or blockquotes
                    if header_idx > 0:
                        for pre_vals in rows_data[:header_idx]:
                            if len(pre_vals) == 1:
                                lines.append(f"#### {pre_vals[0]}")
                            else:
                                lines.append("> " + " | ".join(pre_vals))
                        lines.append("")

                    table_rows = rows_data[header_idx:]
                    if table_rows:
                        header = table_rows[0]
                        num_cols = (
                            max(len(header), max(len(r) for r in table_rows[1:]))
                            if len(table_rows) > 1
                            else len(header)
                        )
                        num_cols = max(num_cols, 1)

                        padded_header = [
                            h if h else column_letter(min_c + j)
                            for j, h in enumerate(header + [""] * (num_cols - len(header)))
                        ]
                        lines.append("| " + " | ".join(padded_header) + " |")
                        lines.append("| " + " | ".join(["---"] * num_cols) + " |")
                        for row_vals in table_rows[1:]:
                            padded = row_vals + [""] * (num_cols - len(row_vals))
                            lines.append("| " + " | ".join(padded[:num_cols]) + " |")

            sheets_text.append("\n".join(lines))

        text = "\n\n---\n\n".join(sheets_text)
        return ParsedDocument(
            text=text,
            raw_metadata={"sheets": wb.sheetnames},
            media_files=all_media_files,
        )
