"""Small parsers, registry, metadata, access tags and the in-memory job tracker."""

import io

import pytest
from docx import Document as DocxDocument
from docx.enum.style import WD_STYLE_TYPE
from docx.oxml.ns import qn
from docx.oxml.parser import OxmlElement

from ragapp.modules.ingestion import jobs
from ragapp.modules.ingestion.metadata.access_tags import validate_access_tag
from ragapp.modules.ingestion.metadata.extractor import extract_metadata
from ragapp.modules.ingestion.parsers.base import ParsedDocument
from ragapp.modules.ingestion.parsers.docx_parser import DocxParser
from ragapp.modules.ingestion.parsers.registry import detect_format, get_parser


def test_markdown_parser_takes_title_from_first_h1():
    parsed = get_parser("markdown").parse("## sub\n# Tiêu đề \nbody".encode())

    assert parsed.raw_metadata == {"title": "Tiêu đề"}
    assert parsed.text.endswith("body")
    assert get_parser("markdown").parse(b"no heading").raw_metadata == {}


def test_text_parser_replaces_invalid_bytes():
    assert get_parser("text").parse(b"ok \xff").text == "ok �"


@pytest.mark.parametrize(
    "filename, expected", [("A.PDF", "pdf"), ("a.docx", "docx"), ("a.markdown", "markdown")]
)
def test_detect_format(filename, expected):
    assert detect_format(filename) == expected


def test_unknown_formats_are_rejected():
    with pytest.raises(ValueError, match="No parser registered for format: pptx"):
        get_parser("pptx")
    with pytest.raises(ValueError, match="Unrecognized file extension"):
        detect_format("deck.pptx")


def test_metadata_prefers_parsed_values():
    parsed = ParsedDocument(text="", raw_metadata={"title": "T", "author": "A", "version": 3})

    meta = extract_metadata(parsed, "file.docx")
    assert (meta.title, meta.author, meta.version) == ("T", "A", 3)
    assert extract_metadata(ParsedDocument(text=""), "file.docx").title == "file.docx"


@pytest.mark.parametrize("tag", ["", "  ", None, "x" * 65])
def test_invalid_access_tags(tag):
    with pytest.raises(ValueError):
        validate_access_tag(tag)


def _outline(paragraph, value):
    element = OxmlElement("w:outlineLvl")
    if value is not None:
        element.set(qn("w:val"), value)
    paragraph._p.get_or_add_pPr().append(element)


def test_docx_headings_tables_and_properties():
    doc = DocxDocument()
    doc.add_paragraph("Manual", style="Title")
    doc.styles.add_style("Tiêu đề 2", WD_STYLE_TYPE.PARAGRAPH)
    doc.add_paragraph("Localised", style="Tiêu đề 2")
    _outline(doc.add_paragraph("Outlined"), "8")
    _outline(doc.add_paragraph("Broken outline"), "abc")
    doc.add_paragraph("   ")
    table = doc.add_table(rows=3, cols=3)
    table.cell(0, 0).merge(table.cell(0, 1)).text = "A|B"
    table.cell(0, 2).text = "C"
    table.cell(1, 0).text = "1\n2"
    table.cell(1, 1).text = "3"
    table.cell(1, 2).text = "4"
    doc.add_table(rows=1, cols=2)  # entirely empty: omitted
    doc.core_properties.title = "Core title"
    doc.core_properties.author = "Author"
    out = io.BytesIO()
    doc.save(out)

    parsed = DocxParser().parse(out.getvalue())

    assert parsed.text.split("\n\n") == [
        "# Manual",
        "## Localised",
        "###### Outlined",  # outline level 8 is capped at Markdown's six
        "Broken outline",
        "| A\\|B | C |  |\n| --- | --- | --- |\n| 1<br>2 | 3 | 4 |",
    ]
    assert parsed.raw_metadata["title"] == "Core title"
    assert parsed.raw_metadata["author"] == "Author"
    assert parsed.raw_metadata["headings"] == ["Manual", "Localised", "Outlined"]


# --- job tracker ----------------------------------------------------------------


@pytest.fixture(autouse=True)
def clean_jobs(monkeypatch):
    monkeypatch.setattr(jobs, "_JOBS", {})


def test_progress_is_clamped_and_zero_counts_do_not_erase_totals():
    job = jobs.create_job()

    jobs.update_job_progress(job.job_id, 150, "embedding", "m", chunks_processed=3, total_chunks=9)
    assert (job.progress, job.stage) == (100, jobs.JobStage.EMBEDDING)
    jobs.update_job_progress(job.job_id, -5, "no-such-stage", "n")

    assert (job.progress, job.stage, job.message) == (0, jobs.JobStage.PARSING, "n")
    assert (job.chunks_processed, job.total_chunks) == (3, 9)


def test_cancelled_jobs_ignore_later_transitions():
    job = jobs.create_job()
    assert jobs.cancel_job(job.job_id) is True

    jobs.mark_running(job.job_id)
    jobs.update_job_progress(job.job_id, 50, "indexing", "m")
    jobs.mark_done(job.job_id, "d", "v", total_chunks=4)
    jobs.mark_failed(job.job_id, "boom")

    assert (job.status, job.progress, job.document_id, job.error) == (
        jobs.JobStatus.CANCELLED,
        0,
        None,
        None,
    )
    assert jobs.is_job_cancelled(job.job_id)


def test_terminal_states_cannot_be_cancelled_and_unknown_ids_are_ignored():
    done, failed = jobs.create_job(), jobs.create_job()
    jobs.mark_done(done.job_id, "d", "v", total_chunks=4)
    jobs.mark_failed(failed.job_id, "boom")

    assert (done.total_chunks, done.chunks_processed) == (4, 4)
    assert failed.message == "Thất bại: boom"
    assert jobs.cancel_job(done.job_id) is False
    assert jobs.cancel_job(failed.job_id) is False
    assert jobs.cancel_job("missing") is False
    assert jobs.is_job_cancelled("missing") is False
    jobs.mark_running("missing")
    jobs.mark_done("missing", "d", None)
    jobs.mark_failed("missing", "x")
    assert len(jobs._JOBS) == 2


def test_pruning_evicts_oldest_finished_jobs_only():
    running, old, new = jobs.create_job(), jobs.create_job(), jobs.create_job()
    old.status = new.status = jobs.JobStatus.DONE
    old.updated_at, new.updated_at = "2026-01-01", "2026-02-01"

    jobs._prune_jobs(max_jobs=2)

    assert set(jobs._JOBS) == {running.job_id, new.job_id}
