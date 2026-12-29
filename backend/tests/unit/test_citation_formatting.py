"""Locator formatting, citation mapping, locator parsing and sheet-grid windows."""

import io

import openpyxl
import pytest

from ragapp.modules.citations.formatter import (
    breadcrumb,
    legacy_flat_fields,
    legacy_locator_from_text,
    prompt_source_header,
    resolve_locator,
)
from ragapp.modules.citations.locator import (
    ImageLocator,
    PageLocator,
    SectionLocator,
    SheetLocator,
    parse_a1,
    parse_locator,
)
from ragapp.modules.citations.mapper import build_citation, normalize_score
from ragapp.modules.citations.sheet_grid import _WorkbookCache, build_sheet_grid
from ragapp.modules.citations.verifier import (
    Claim,
    ClaimResult,
    LexicalSupportJudge,
    VerificationReport,
    strip_unsupported,
)
from ragapp.modules.query_pipeline.guardrail import evaluate_guardrail
from ragapp.modules.retrieval.base import ScoredPassage

SHEET = SheetLocator(sheet="S1", range="A1:B2", section_path=["1. Intro", "Table"])
IMAGE = ImageLocator(media_url="u", anchor_sheet="S1", anchor_cell="C3", anchor_page=4)


@pytest.mark.parametrize(
    "locator, trail, flat",
    [
        (None, [], (None, None)),
        (SHEET, ["S1", "1. Intro", "Table", "A1:B2"], (None, "S1")),
        (SheetLocator(sheet="S1"), ["S1"], (None, "S1")),
        (PageLocator(page_start=2), ["p.2"], (2, None)),
        (PageLocator(page_start=2, page_end=2), ["p.2"], (2, None)),
        (PageLocator(page_start=2, page_end=4), ["p.2-4"], (2, None)),
        (SectionLocator(heading_path=["A", "B"]), ["A", "B"], (None, None)),
        (IMAGE, ["S1", "C3"], (4, "S1")),
        (ImageLocator(media_url="u"), [], (None, None)),
    ],
)
def test_breadcrumb_and_flat_fields(locator, trail, flat):
    assert breadcrumb(locator) == trail
    assert legacy_flat_fields(locator) == flat


@pytest.mark.parametrize(
    "metadata, header",
    [
        ({}, ""),
        (
            {"document_title": "T", "file_name": "f.xlsx", "locator": SHEET.model_dump()},
            "[document=T | file=f.xlsx | sheet=S1 | cells=A1:B2 | section=1. Intro > Table]\n",
        ),
        ({"locator": {"kind": "sheet", "sheet": "S1"}}, "[sheet=S1]\n"),
        ({"locator": {"kind": "page", "page_start": 3}}, "[page=3]\n"),
        ({"locator": {"kind": "page", "page_start": 3, "page_end": 5}}, "[page=3-5]\n"),
        ({"locator": {"kind": "section", "heading_path": ["A", "B"]}}, "[section=A > B]\n"),
        ({"sheet_name": "Old", "page_number": 9}, "[sheet=Old | page=9]\n"),
        ({"locator": {"kind": "section"}, "deprecated": True}, "[status=DEPRECATED]\n"),
    ],
)
def test_prompt_source_header(metadata, header):
    assert prompt_source_header(metadata) == header


def test_persisted_locator_wins_over_text_heuristics():
    persisted = {"locator": {"kind": "page", "page_start": 8}}

    assert resolve_locator(persisted, "### Sheet: X") == (PageLocator(page_start=8), False)
    assert resolve_locator(None, "### Sheet: X | more") == (SheetLocator(sheet="X"), True)
    assert legacy_locator_from_text("[page 4] a [Page 2]") == PageLocator(page_start=2, page_end=4)
    assert legacy_locator_from_text("nothing") is None


@pytest.mark.parametrize("raw", [None, {}, {"kind": "unknown"}, {"kind": "page"}, "text"])
def test_malformed_locators_are_ignored(raw):
    assert parse_locator(raw) is None


@pytest.mark.parametrize(
    "rng, expected",
    [(None, None), ("garbage", None), ("c3", (3, 3, 3, 3)), ("$D$9:B2", (2, 2, 9, 4))],
)
def test_parse_a1(rng, expected):
    assert parse_a1(rng) == expected


def _passage(text="body", score=0.5, **metadata):
    return ScoredPassage(
        passage_id="p", document_id="v", text=text, score=score, access_tag="public", metadata=metadata
    )


def test_citation_flags_and_table_snippet():
    table = {"headers": ["a"], "rows": [["1"]], "row_numbers": [2]}

    citation = build_citation(1, _passage(deprecated=True, confidence=0.4, table=table, page_number=3))

    assert citation.flags == ["deprecated", "legacy_locator", "low_confidence"]
    assert citation.snippet_table.rows == [["1"]]
    assert citation.page_number == 3


@pytest.mark.parametrize("table", [None, {"headers": []}, {"headers": ["a"], "rows": "bad"}])
def test_invalid_table_metadata_is_dropped(table):
    assert build_citation(1, _passage(table=table)).snippet_table is None


def test_normalize_score_stays_within_unit_interval():
    assert normalize_score(None) is None
    assert normalize_score(0.0) == 0.0
    assert normalize_score(0.9) == 0.9
    assert 0.0 <= normalize_score(-100.0) < 0.001
    assert 0.999 < normalize_score(100.0) <= 1.0


def test_report_summary_and_empty_report():
    report = VerificationReport(
        [ClaimResult(Claim("a", (1, 2)), True, (1,)), ClaimResult(Claim("b", ()), None)]
    )

    assert report.summary() == {
        "claims": 2.0,
        "uncited_rate": 0.5,
        "unsupported_rate": 0.0,
        "citation_precision": 0.5,
    }
    assert set(VerificationReport().summary().values()) == {0.0}


async def test_lexical_judge_rejects_claims_with_only_stop_words():
    assert await LexicalSupportJudge().supports("the and of", "the and of") is False


def test_strip_unsupported_removes_a_long_rejected_sentence_and_keeps_its_neighbours():
    rejected = "The moon is entirely made of aged cheddar cheese according to this."
    answer = f"Beams are made of steel. {rejected} Slabs are concrete."
    report = VerificationReport(
        [
            ClaimResult(Claim(rejected, (1,)), False),
            ClaimResult(Claim("Slabs are concrete.", (2,)), True, (2,)),
        ]
    )

    assert strip_unsupported(answer, report) == "Beams are made of steel. Slabs are concrete."


# --- guardrail ------------------------------------------------------------------


@pytest.mark.parametrize(
    "score, retriever, tau, abstain, confidence",
    [
        (0.0, "cross_encoder", 0.04, True, 0.0),
        (0.039, "cross_encoder", 0.04, True, 0.039),  # probabilities are compared as they are
        (0.041, "cross_encoder", 0.04, False, 0.041),
        (0.9, "cross_encoder", 0.04, False, 0.9),
        (50.0, "cross_encoder", 0.04, False, 1.0),  # a raw logit is squashed once
        (-3.0, None, 0.01, False, 0.0474),
        (0.8, None, 0.5, False, 0.8),
        (0.8, None, 0.9, True, 0.8),
    ],
)
def test_guardrail_scales(score, retriever, tau, abstain, confidence):
    passage = ScoredPassage("p", "d", "t", score, "public", source_retriever=retriever)

    decision = evaluate_guardrail([passage], tau)

    assert (decision.should_abstain, decision.confidence) == (abstain, confidence)


def test_guardrail_raw_rrf_threshold_and_no_passages():
    passage = ScoredPassage("p", "d", "t", 0.02, "public")

    assert evaluate_guardrail([passage], 0.01).should_abstain is False
    assert evaluate_guardrail([passage], 0.03).should_abstain is True
    assert evaluate_guardrail([], 0.5).should_abstain is True


# --- sheet grid -----------------------------------------------------------------


def _workbook(rows, cols):
    workbook = openpyxl.Workbook()
    sheet = workbook.active
    sheet.title = "S"
    sheet.cell(1, 1, "first")
    sheet.cell(rows, cols, "last")
    return workbook


def test_grid_without_range_shows_the_top_of_the_sheet():
    grid = build_sheet_grid(_workbook(60, 3), "S", None)

    assert grid.window.model_dump() == {"row_start": 1, "col_start": 1, "row_end": 40, "col_end": 3}
    assert grid.highlight is None and grid.header_row is None and grid.truncated is False


def test_grid_truncates_huge_ranges_and_skips_outside_merges():
    workbook = _workbook(400, 80)
    sheet = workbook["S"]
    sheet.merge_cells("A1:B1")
    sheet.merge_cells("A300:B300")

    grid = build_sheet_grid(workbook, "S", "A1:BZ300", padding=0)

    assert grid.truncated is True
    assert (len(grid.rows), len(grid.columns)) == (150, 40)
    assert [m.row_start for m in grid.merges] == [1]


def test_grid_extends_to_a_distant_header_when_it_fits():
    grid = build_sheet_grid(_workbook(60, 5), "S", "B30:C31", padding=2, header_range="B5:D5")

    assert (grid.window.row_start, grid.window.row_end) == (4, 33)
    assert grid.header_row == 5
    far = build_sheet_grid(_workbook(400, 5), "S", "B300", padding=2, header_range="B5:D5")
    assert far.window.row_start == 298


def test_grid_unknown_sheet():
    with pytest.raises(KeyError):
        build_sheet_grid(_workbook(2, 2), "Missing", None)


def test_workbook_cache_reuses_and_evicts_least_recently_used():
    loads: list[str] = []

    def loader(key):
        def load():
            loads.append(key)
            buffer = io.BytesIO()
            openpyxl.Workbook().save(buffer)
            return buffer.getvalue()

        return load

    cache = _WorkbookCache(size=2)
    first = cache.get("a", loader("a"))
    cache.get("b", loader("b"))
    assert cache.get("a", loader("a")) is first
    cache.get("c", loader("c"))  # evicts "b"
    cache.get("a", loader("a"))
    cache.get("b", loader("b"))

    assert loads == ["a", "b", "c", "b"]
