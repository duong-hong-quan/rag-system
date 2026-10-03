import io

from docx import Document as DocxDocument

from ragapp.modules.ingestion.chunking.base import TextChunk
from ragapp.modules.ingestion.chunking.structure_aware import (
    StructureAwareChunker,
    attach_text_locators,
)
from ragapp.modules.ingestion.parsers.docx_parser import DocxParser
from ragapp.modules.ingestion.parsers.pdf_parser import PdfParser


def _minimal_pdf(pages: list[list[tuple[float, float, float, str]]]) -> bytes:
    """Builds a valid PDF (US Letter 612x792) whose pages draw Helvetica text
    items `(x, y, font_size, text)` at known baselines."""
    objects: list[bytes] = []
    kids = " ".join(f"{4 + 2 * i} 0 R" for i in range(len(pages)))
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objects.append(f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode())
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    for items in pages:
        stream = "".join(f"BT /F1 {size} Tf {x} {y} Td ({text}) Tj ET\n" for x, y, size, text in items)
        page_no = len(objects) + 1
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {page_no + 1} 0 R >>".encode()
        )
        data = stream.encode()
        objects.append(b"<< /Length %d >>\nstream\n" % len(data) + data + b"endstream")

    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for i, obj in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{i} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode())
    out.write(f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF".encode())
    return out.getvalue()


def test_pdf_blocks_carry_page_bbox_and_heading_section():
    pdf = _minimal_pdf(
        [
            [
                (72, 720, 24, "Order Management"),
                (72, 680, 11, "Orders can be split into several deliveries."),
                (72, 666, 11, "Each delivery keeps its own status."),
            ],
            [(72, 400, 11, "Second page body text about invoices.")],
        ]
    )
    parsed = PdfParser().parse(pdf)
    assert "[Page 1]" in parsed.text and "[Page 2]" in parsed.text

    heading = next(b for b in parsed.blocks if "Order Management" in b.text)
    body = next(b for b in parsed.blocks if "split into several" in b.text)
    page2 = next(b for b in parsed.blocks if "invoices" in b.text)

    assert heading.text.startswith("## ")
    assert body.section_path == ["Order Management"]
    assert "own status" in body.text  # adjacent lines merged into one paragraph
    assert body.locator["kind"] == "page" and body.locator["page_start"] == 1
    x0, y0, x1, y1 = body.locator["bbox"]
    # Baselines 680/666 on a 792pt page -> roughly 0.14..0.17 from the top.
    assert 0.10 < x0 < 0.13 and 0.12 < y0 < 0.16 and 0.15 < y1 < 0.19 and x1 > x0
    assert page2.locator["page_start"] == 2


def test_pdf_chunks_union_bbox_on_same_page():
    pdf = _minimal_pdf([[(72, 700, 11, "First paragraph."), (72, 500, 11, "Far second paragraph.")]])
    chunks = StructureAwareChunker().chunk_blocks(PdfParser().parse(pdf).blocks)
    assert len(chunks) == 1
    loc = chunks[0].metadata["locator"]
    assert loc["kind"] == "page" and loc["page_start"] == loc["page_end"] == 1
    assert loc["bbox"][1] < 0.15 and loc["bbox"][3] > 0.35  # spans both paragraphs
    assert chunks[0].text.startswith("[Page 1]")


def test_docx_headings_and_tables_produce_section_locators():
    doc = DocxDocument()
    doc.add_heading("Ordering", level=1)
    doc.add_paragraph("Intro paragraph.")
    doc.add_heading("Split order", level=2)
    doc.add_paragraph("Split rules here.")
    table = doc.add_table(rows=2, cols=2)
    table.cell(0, 0).text, table.cell(0, 1).text = "Field", "Rule"
    table.cell(1, 0).text, table.cell(1, 1).text = "Qty", "> 0"
    buf = io.BytesIO()
    doc.save(buf)

    parsed = DocxParser().parse(buf.getvalue())
    assert "# Ordering" in parsed.text
    assert "## Split order" in parsed.text
    assert "| Field | Rule |" in parsed.text
    assert parsed.text.index("## Split order") < parsed.text.index("| Field | Rule |")

    chunks = attach_text_locators(
        [TextChunk(index=0, text=parsed.text.split("## Split order")[0]),
         TextChunk(index=1, text="## Split order" + parsed.text.split("## Split order")[1])],
        "docx",
    )
    assert chunks[0].metadata["locator"]["heading_path"] == ["Ordering"]
    assert chunks[1].metadata["locator"]["heading_path"] == ["Ordering", "Split order"]
