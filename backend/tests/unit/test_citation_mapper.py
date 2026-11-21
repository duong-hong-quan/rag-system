from ragapp.modules.citations import map_citations, normalize_answer_markers
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.fusion import configured_max_fused_score


def _passage(pid: str, text: str) -> ScoredPassage:
    return ScoredPassage(
        passage_id=pid, document_id="doc", text=text, score=1.0, access_tag="public"
    )


def test_maps_markers_to_passages_ordered_ascending_by_marker():
    passages = [_passage("a", "text A"), _passage("b", "text B")]
    citations = map_citations("Some claim [2]. Another claim [1].", passages)

    assert [c.marker_index for c in citations] == [1, 2]
    assert citations[0].passage_id == "a"
    assert citations[1].passage_id == "b"


def test_ignores_out_of_range_markers():
    passages = [_passage("a", "text A")]
    citations = map_citations("Claim [5].", passages)
    assert citations == []


def test_dedupes_repeated_markers():
    passages = [_passage("a", "text A")]
    citations = map_citations("Claim [1]. Same claim again [1].", passages)
    assert len(citations) == 1


def test_extracts_rich_metadata_and_score():
    passage = ScoredPassage(
        passage_id="p1",
        document_id="doc1",
        text="[Page 3] Financial report statement",
        score=0.92,
        access_tag="public",
        metadata={
            "document_title": "Annual Report 2025",
            "file_name": "annual_report.pdf",
            "page_number": 3,
        },
    )
    citations = map_citations("Here is the statement [1].", [passage])
    assert len(citations) == 1
    assert citations[0].document_title == "Annual Report 2025"
    assert citations[0].file_name == "annual_report.pdf"
    assert citations[0].page_number == 3
    assert citations[0].score == 0.92


def test_normalizes_rrf_scores():
    # Rank 1 in both retrievers gives the configured maximum, (w_bm25 + w_dense) / (k + 1)
    raw_rrf_score = configured_max_fused_score()
    passage = ScoredPassage(
        passage_id="p1",
        document_id="doc1",
        text="Ticket #31845 resolution",
        score=raw_rrf_score,
        access_tag="internal",
    )
    citations = map_citations("Found ticket [1].", [passage])
    assert len(citations) == 1
    # Normalized score should be 1.0 (100%), not 0.0328 (3%)
    assert citations[0].score == 1.0


def test_maps_grouped_and_prefixed_markers():
    passages = [_passage("a", "text A"), _passage("b", "text B"), _passage("c", "text C")]
    citations = map_citations("Claims combined [1, 2] and prefixed [#3].", passages)
    assert [c.marker_index for c in citations] == [1, 2, 3]
    assert citations[0].passage_id == "a"
    assert citations[1].passage_id == "b"
    assert citations[2].passage_id == "c"



def test_normalizes_marker_variants_to_canonical_form():
    answer = "A [#1]. B [^2]. C [#1, #3]. Out of range [9]. Duplicate [2, 2]."
    assert normalize_answer_markers(answer, max_marker=3) == (
        "A [1]. B [2]. C [1, 3]. Out of range . Duplicate [2]."
    )


def test_v2_fields_come_from_persisted_chunk_metadata():
    passage = ScoredPassage(
        passage_id="p1",
        document_id="ver-1",
        text="### Sheet: SCREEN-004\n| No | Name |\n| --- | --- |\n| 8 | Status |",
        score=0.8,
        access_tag="public",
        metadata={
            "document_title": "Spec",
            "file_name": "Spec.xlsx",
            "logical_document_id": "doc-1",
            "source_format": "xlsx",
            "deprecated": True,
            "locator": {
                "kind": "sheet",
                "sheet": "SCREEN-004",
                "range": "H13:R13",
                "row_start": 13,
                "row_end": 13,
                "header_range": "H5:R5",
                "section_path": ["1. Mô tả màn hình"],
                "item_key": "8",
            },
            "table": {"headers": ["No", "Name"], "rows": [["8", "Status"]], "row_numbers": [13]},
        },
    )
    citation = map_citations("Status filter [1].", [passage])[0]
    assert citation.document is not None
    assert citation.document.document_id == "doc-1"
    assert citation.document.version_id == "ver-1"
    assert citation.locator is not None and citation.locator.kind == "sheet"
    assert citation.breadcrumb == ["SCREEN-004", "1. Mô tả màn hình", "H13:R13"]
    assert citation.snippet_table is not None
    assert citation.snippet_table.row_numbers == [13]
    assert citation.sheet_name == "SCREEN-004"  # v1 field kept in sync
    assert citation.flags == ["deprecated"]
    dumped = citation.model_dump(mode="json")
    assert dumped["locator"]["range"] == "H13:R13"


def test_chunks_without_metadata_fall_back_to_legacy_locator():
    citation = map_citations("x [1]", [_passage("a", "[Page 4] text [Page 5]")])[0]
    assert citation.locator is not None and citation.locator.kind == "page"
    assert citation.page_number == 4
    assert "legacy_locator" in citation.flags
