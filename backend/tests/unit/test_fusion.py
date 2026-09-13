from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.fusion import reciprocal_rank_fusion


def _passage(pid: str) -> ScoredPassage:
    return ScoredPassage(
        passage_id=pid, document_id="doc", text="t", score=0.0, access_tag="public"
    )


def test_rrf_ranks_items_appearing_in_both_lists_highest():
    list_a = [_passage("x"), _passage("y"), _passage("z")]
    list_b = [_passage("y"), _passage("x"), _passage("w")]

    fused = reciprocal_rank_fusion([list_a, list_b], k=60)

    assert [p.passage_id for p in fused[:2]] == ["x", "y"] or [p.passage_id for p in fused[:2]] == [
        "y",
        "x",
    ]
    assert fused[0].score > fused[-1].score


def test_rrf_handles_disjoint_lists():
    list_a = [_passage("only-a")]
    list_b = [_passage("only-b")]

    fused = reciprocal_rank_fusion([list_a, list_b])

    assert {p.passage_id for p in fused} == {"only-a", "only-b"}
