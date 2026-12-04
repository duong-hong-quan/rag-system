"""Embedded-image extraction from the xlsx package, using hand-built OOXML parts."""

import io
import zipfile

import openpyxl
from openpyxl.drawing.image import Image
from PIL import Image as PILImage

from ragapp.modules.ingestion.ir import Block
from ragapp.modules.ingestion.parsers.xlsx_parser import (
    XlsxParser,
    _slugify,
    render_context_line,
    render_sheet_markdown,
)

_PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_XDR = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
_A = "http://schemas.openxmlformats.org/drawingml/2006/main"


def _rels(*entries):
    body = "".join(
        f'<Relationship Id="{rid}" Type="{_REL}/{kind}" Target="{target}"/>'
        for rid, kind, target in entries
    )
    return f'<Relationships xmlns="{_PKG}">{body}</Relationships>'


def _anchor(embed, col=None, row=None):
    position = ""
    if col is not None:
        position = f"<xdr:from><xdr:col>{col}</xdr:col><xdr:row>{row}</xdr:row></xdr:from>"
    return f'<xdr:twoCellAnchor>{position}<a:blip r:embed="{embed}"/></xdr:twoCellAnchor>'


def _zip(parts):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        for name, data in parts.items():
            archive.writestr(name, data)
    return out.getvalue()


def _package():
    sheets = [
        ("UI Mock", "r1"),  # has images
        ("No rels", "r2"),
        ("Comments only", "r3"),  # only a vmlDrawing relationship
        ("Dangling", "r4"),  # drawing part missing
        ("Unmapped", "r99"),  # no workbook relationship
        ("No drawing rels", "r5"),
    ]
    sheet_xml = "".join(f'<sheet name="{n}" r:id="{rid}"/>' for n, rid in sheets)
    return {
        "xl/workbook.xml": f'<workbook xmlns="{_MAIN}" xmlns:r="{_REL}"><sheets>{sheet_xml}</sheets></workbook>',
        "xl/_rels/workbook.xml.rels": _rels(
            *[(f"r{i}", "worksheet", f"worksheets/sheet{i}.xml") for i in range(1, 6)]
        ),
        "xl/worksheets/_rels/sheet1.xml.rels": _rels(
            ("a", "drawing", "../drawings/drawing1.xml")
        ),
        "xl/worksheets/_rels/sheet3.xml.rels": _rels(
            ("a", "vmlDrawing", "../drawings/vml.vml")
        ),
        "xl/worksheets/_rels/sheet4.xml.rels": _rels(
            ("a", "drawing", "../drawings/missing.xml")
        ),
        "xl/worksheets/_rels/sheet5.xml.rels": _rels(
            ("a", "drawing", "../drawings/drawing5.xml")
        ),
        "xl/drawings/_rels/drawing1.xml.rels": _rels(
            ("i1", "image", "../media/a.PNG"),
            ("i2", "image", "../media/b.gif"),
            ("i3", "image", "../media/gone.png"),
        ),
        "xl/drawings/drawing1.xml": (
            f'<xdr:wsDr xmlns:xdr="{_XDR}" xmlns:a="{_A}" xmlns:r="{_REL}">'
            f"{_anchor('i1', 2, 7)}{_anchor('i2')}{_anchor('i3', 0, 0)}{_anchor('unknown', 0, 0)}"
            "</xdr:wsDr>"
        ),
        "xl/drawings/drawing5.xml": (
            f'<xdr:wsDr xmlns:xdr="{_XDR}" xmlns:a="{_A}" xmlns:r="{_REL}">{_anchor("i1", 1, 1)}</xdr:wsDr>'
        ),
        "xl/media/a.PNG": b"png-bytes",
        "xl/media/b.gif": b"gif-bytes",
    }


def test_extract_media_maps_images_to_sheets_with_anchor_positions():
    sheet_images, files = XlsxParser()._extract_media(_zip(_package()))

    assert list(sheet_images) == ["UI Mock"]
    assert sheet_images["UI Mock"] == [
        {"media_name": "UI_Mock_img1.png", "row": 7, "col": 2, "alt": "UI Mock - image 1"},
        {"media_name": "UI_Mock_img2.gif", "row": 0, "col": 0, "alt": "UI Mock - image 2"},
    ]
    assert files == [
        ("UI_Mock_img1.png", b"png-bytes", "image/png"),
        ("UI_Mock_img2.gif", b"gif-bytes", "image/gif"),
    ]


def test_extract_media_ignores_packages_without_a_workbook():
    assert XlsxParser()._extract_media(_zip({"other.xml": "<x/>"})) == ({}, [])


def test_extract_media_is_best_effort_on_corrupt_input(caplog):
    assert XlsxParser()._extract_media(b"not a zip") == ({}, [])
    assert "xlsx media extraction failed" in caplog.text


def test_parse_places_extracted_images_in_the_sheet_they_float_over():
    picture = io.BytesIO()
    PILImage.new("RGB", (4, 4), "red").save(picture, "PNG")
    picture.seek(0)
    workbook = openpyxl.Workbook()
    sheet = workbook.active
    sheet.title = "Mock"
    sheet["A1"] = "1. Screen"
    sheet["A2"] = "Login form"
    sheet.add_image(Image(picture), "C3")
    hidden = workbook.create_sheet("Hidden")
    hidden["A1"] = "do not index"
    hidden.sheet_state = "hidden"
    workbook.create_sheet("Empty")
    saved = io.BytesIO()
    workbook.save(saved)
    # Excel writes part targets relative to the source part; openpyxl writes them absolute.
    with zipfile.ZipFile(saved) as source:
        parts = {name: source.read(name) for name in source.namelist()}
    for name in parts:
        if name.startswith(("xl/worksheets/_rels/", "xl/drawings/_rels/")):
            parts[name] = parts[name].replace(b'"/xl/', b'"../')

    parsed = XlsxParser().parse(_zip(parts))

    url = "/api/documents/__DOCUMENT_ID__/media/Mock_img1.png"
    (image,) = [b for b in parsed.blocks if b.type == "image"]
    assert image.media_urls == [url]
    assert image.locator["range"] == "C3"
    assert image.section_path == ["1. Screen"]
    assert [m[0] for m in parsed.media_files] == ["Mock_img1.png"]
    assert f"![Mock - image 1]({url})" in parsed.text
    assert parsed.raw_metadata == {"sheets": ["Mock"]}
    assert "do not index" not in parsed.text


def test_table_of_contents_titles_are_copied_onto_each_listed_sheet():
    workbook = openpyxl.Workbook()
    toc = workbook.active
    toc.title = "Index"
    toc.append(["No", "Sheet", "Title"])
    for number, (name, title) in enumerate(
        [("S1", "Orders"), ("S2", "Stock"), ("S3", "Users")], start=1
    ):
        toc.append([str(number), name, title])
        child = workbook.create_sheet(name)
        child["A1"] = f"body of {name}"
    saved = io.BytesIO()
    workbook.save(saved)

    parsed = XlsxParser().parse(saved.getvalue())

    by_sheet = {b.group: b.context for b in parsed.blocks if b.group != "Index"}
    assert by_sheet == {"S1": {"Title": "Orders"}, "S2": {"Title": "Stock"}, "S3": {"Title": "Users"}}
    assert "### Sheet: S2\n\n> **Title**: Stock\n\nbody of S2" in parsed.text


def test_slugify_and_markdown_rendering_helpers():
    assert _slugify("UI Mock (v2)") == "UI_Mock_v2"
    assert _slugify("x" * 40) == "x" * 30
    assert _slugify("***") == "img"
    assert render_context_line({}) == ""
    assert render_context_line({"A": "1\n2", "B": "3"}) == "> **A**: 1 2 | **B**: 3"

    def block(text, path):
        return Block(type="text", text=text, locator={}, group="S", section_path=path)

    rendered = render_sheet_markdown(
        "S", {}, [block("a", ["One"]), block("b", ["One"]), block("c", []), block("d", ["Two"])]
    )
    assert rendered == "### Sheet: S\n\n#### One\n\na\n\nb\n\nc\n\n#### Two\n\nd"
