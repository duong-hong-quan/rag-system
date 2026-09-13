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
