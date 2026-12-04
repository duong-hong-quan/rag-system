import io
import logging
import re
import zipfile
from typing import Any

import openpyxl
from defusedxml import ElementTree as ET

from ragapp.modules.ingestion.ir import Block
from ragapp.modules.ingestion.parsers.base import ParsedDocument
from ragapp.modules.ingestion.parsers.xlsx_layout import (
    SheetImage,
    SheetLayoutAnalyzer,
    build_sheet_aliases,
)

logger = logging.getLogger(__name__)


def _slugify(name: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9_\-]+", "_", name).strip("_")
    return s[:30] if s else "img"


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
                                            "alt": f"{sheet_name} - image {img_counter - 1}",
                                        }
                                    )
                                    all_media_files.append((media_name, img_data, mime))
                    if sheet_img_list:
                        sheet_images[sheet_name] = sheet_img_list
        except Exception:
            # Media extraction is best-effort: text content is still indexed.
            logger.warning("xlsx media extraction failed", exc_info=True)
        return sheet_images, all_media_files

    def parse(self, file_bytes: bytes) -> ParsedDocument:
        sheet_images, all_media_files = self._extract_media(file_bytes)
        wb = openpyxl.load_workbook(filename=io.BytesIO(file_bytes), data_only=True)

        all_blocks: list[Block] = []
        sheet_blocks: dict[str, list[Block]] = {}
        sheet_context: dict[str, dict[str, str]] = {}
        for ws in wb.worksheets:
            if ws.sheet_state != "visible":
                continue
            images = [
                SheetImage(
                    url=f"/api/documents/__DOCUMENT_ID__/media/{img['media_name']}",
                    alt=img["alt"],
                    row=int(img["row"]) + 1,
                    col=int(img["col"]) + 1,
                )
                for img in sheet_images.get(ws.title, [])
            ]
            analyzer = SheetLayoutAnalyzer(ws, images)
            blocks = analyzer.analyze()
            if not blocks:
                continue
            sheet_blocks[ws.title] = blocks
            sheet_context[ws.title] = analyzer.context
            all_blocks.extend(blocks)

        # Enrich every sheet with its table-of-contents entry (human title, etc.).
        aliases = build_sheet_aliases(all_blocks, list(sheet_blocks))
        for name, blocks in sheet_blocks.items():
            extra = {k: v for k, v in aliases.get(name, {}).items() if k not in sheet_context[name]}
            if extra:
                sheet_context[name].update(extra)
                for b in blocks:
                    b.context = dict(sheet_context[name])

        text = "\n\n---\n\n".join(
            render_sheet_markdown(name, sheet_context[name], blocks)
            for name, blocks in sheet_blocks.items()
        )
        return ParsedDocument(
            text=text,
            raw_metadata={"sheets": list(sheet_blocks)},
            media_files=all_media_files,
            blocks=all_blocks,
        )


def render_context_line(context: dict[str, str]) -> str:
    if not context:
        return ""
    return "> " + " | ".join(f"**{k}**: {v}".replace("\n", " ") for k, v in context.items())


def render_sheet_markdown(name: str, context: dict[str, str], blocks: list[Block]) -> str:
    """Flat markdown view of a sheet (document preview / legacy consumers)."""
    lines = [f"### Sheet: {name}"]
    if ctx := render_context_line(context):
        lines.append(ctx)
    current_section: list[str] = []
    for block in blocks:
        if block.section_path != current_section:
            current_section = block.section_path
            if current_section:
                lines.append(f"#### {current_section[-1]}")
        lines.append(block.text)
    return "\n\n".join(lines)
