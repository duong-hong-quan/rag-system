from ragapp.modules.query_pipeline.citation_mapper import map_citations
from ragapp.modules.retrieval.base import ScoredPassage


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
    # An exact match at rank 1 across 2 retrievers gives 2 / 61 ≈ 0.0327869
    raw_rrf_score = 2.0 / 61.0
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

