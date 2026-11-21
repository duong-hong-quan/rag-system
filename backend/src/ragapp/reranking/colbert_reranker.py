"""Late-interaction reranker, kept as a lower-latency fallback if the full
cross-encoder does not meet the P95 latency budget (proposal §components).

Not implemented yet — this is the config-selectable slot for that swap.
Wire a ColBERT checkpoint (e.g. via `ragatouille` or a hosted ColBERT
endpoint) here when latency instrumentation shows the cross-encoder is the
bottleneck (see plan §5, "Cross-encoder hosting").
"""

from ragapp.modules.retrieval.base import ScoredPassage


class ColBERTReranker:
    async def rerank(
        self, query: str, candidates: list[ScoredPassage], top_k: int
    ) -> list[ScoredPassage]:
        raise NotImplementedError(
            "ColBERT reranker is a planned latency fallback; not yet implemented. "
            "Select `reranker=identity` or `reranker=cross_encoder` in settings."
        )
