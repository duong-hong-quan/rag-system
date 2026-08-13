"""Reciprocal Rank Fusion (proposal eq. 1): RRF(d) = sum_r 1/(k + rank_r(d)).

Pure function, no side effects, unit-testable against synthetic ranked lists
independent of any real retriever.
"""

from ragapp.retrieval.base import ScoredPassage

DEFAULT_RRF_K = 60


def reciprocal_rank_fusion(
    ranked_lists: list[list[ScoredPassage]], k: int = DEFAULT_RRF_K
) -> list[ScoredPassage]:
    """Merge N independently-ranked passage lists into one fused ranking.

    Passages are matched by `passage_id`; a passage absent from a given list
    contributes 0 to that list's term (rather than being penalized further).
    """
    scores: dict[str, float] = {}
    representative: dict[str, ScoredPassage] = {}

    for ranked_list in ranked_lists:
        for rank, passage in enumerate(ranked_list, start=1):
            scores[passage.passage_id] = scores.get(passage.passage_id, 0.0) + 1.0 / (k + rank)
            representative.setdefault(passage.passage_id, passage)

    fused = [
        _with_score(representative[pid], score) for pid, score in scores.items()
    ]
    fused.sort(key=lambda p: p.score, reverse=True)
    return fused


def _with_score(passage: ScoredPassage, score: float) -> ScoredPassage:
    return ScoredPassage(
        passage_id=passage.passage_id,
        document_id=passage.document_id,
        text=passage.text,
        score=score,
        access_tag=passage.access_tag,
        metadata=passage.metadata,
        source_retriever="rrf_fusion",
    )
