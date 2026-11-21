from ragapp.modules.retrieval.base import ScoredPassage

DEFAULT_RRF_K = 60


def max_fused_score(k: int, weights: list[float]) -> float:
    """Upper bound of a weighted RRF score: rank 1 in every list."""
    return sum(weights) / (k + 1)


def configured_max_fused_score() -> float:
    """`max_fused_score` for the deployed hybrid settings (RAGAPP_RRF_K, RAGAPP_HYBRID_*_WEIGHT)."""
    from ragapp.core.config import get_settings

    s = get_settings()
    return max_fused_score(s.rrf_k, [s.hybrid_bm25_weight, s.hybrid_dense_weight])


def reciprocal_rank_fusion(
    ranked_lists: list[list[ScoredPassage]],
    k: int = DEFAULT_RRF_K,
    weights: list[float] | None = None,
) -> list[ScoredPassage]:
    """Weighted RRF. `weights` aligns with `ranked_lists` (default: all 1.0)."""
    if weights is not None and len(weights) != len(ranked_lists):
        raise ValueError("weights must have the same length as ranked_lists")
    scores: dict[str, float] = {}
    representative: dict[str, ScoredPassage] = {}

    for list_idx, ranked_list in enumerate(ranked_lists):
        weight = 1.0 if weights is None else weights[list_idx]
        for rank, passage in enumerate(ranked_list, start=1):
            scores[passage.passage_id] = scores.get(passage.passage_id, 0.0) + weight / (k + rank)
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
