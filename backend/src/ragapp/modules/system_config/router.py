"""Read-only view of the pipeline parameters this instance is actually running with.

Only non-secret tunables are listed, field by field: never serialise `Settings` as a whole."""

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from ragapp.api.deps import Caller
from ragapp.core.config import Settings, get_settings
from ragapp.modules.ingestion.chunking.fixed_window import FixedWindowChunker
from ragapp.modules.ingestion.chunking.structure_aware import StructureAwareChunker
from ragapp.modules.query_pipeline.intent_classifier import QueryIntent
from ragapp.modules.query_pipeline.pipeline import effective_k

router = APIRouter(prefix="/system", tags=["system"])


class PipelineConfigOut(BaseModel):
    embedding_model: str
    embedding_dim: int
    # Chunk sizes count whitespace-separated words, not model tokens.
    flat_chunk_words: int
    flat_chunk_overlap_words: int
    structured_chunk_max_words: int
    retrieval_backend: Literal["stub", "hybrid"]
    lexical_backend: Literal["fts", "bm25_full"]
    retrieval_top_k: int
    aggregate_retrieval_top_k: int
    rrf_k: int
    bm25_weight: float
    dense_weight: float
    reranker: Literal["cross_encoder", "colbert", "identity"]
    reranker_model: str | None
    rerank_candidates: int | None
    rerank_top_k: int
    aggregate_rerank_top_k: int
    guardrail_tau: float
    # False when the threshold is below every score a retrieved top passage normally gets,
    # so the score guardrail only abstains when retrieval returns nothing.
    guardrail_score_effective: bool


def _guardrail(settings: Settings) -> tuple[float, bool]:
    """Mirrors the scale handling in `query_pipeline.guardrail.evaluate_guardrail`."""
    tau = settings.guardrail_tau
    if settings.reranker == "cross_encoder":
        return (tau if tau >= 0.05 else 0.15), True
    weights = [w for w in (settings.hybrid_bm25_weight, settings.hybrid_dense_weight) if w > 0]
    if settings.retrieval_backend != "hybrid" or not weights:
        return tau, True
    # Lowest score a top passage can have: rank 1 in the lighter list only.
    floor = min(weights) / (settings.rrf_k + 1)
    if tau >= 0.05:
        floor = min(weights) / sum(weights)
    return tau, tau > floor


def build_pipeline_config(settings: Settings) -> PipelineConfigOut:
    # Ingestion builds both chunkers with their defaults, so report those, not the settings.
    flat = FixedWindowChunker()
    retrieval_k, rerank_k = effective_k(
        QueryIntent.POINT_LOOKUP,
        settings.retrieval_top_k,
        settings.rerank_top_k,
        settings.pipeline_fixed_k,
    )
    aggregate_retrieval_k, aggregate_rerank_k = effective_k(
        QueryIntent.AGGREGATE_LIST,
        settings.retrieval_top_k,
        settings.rerank_top_k,
        settings.pipeline_fixed_k,
    )
    cross_encoder = settings.reranker == "cross_encoder"
    tau, score_effective = _guardrail(settings)
    return PipelineConfigOut(
        embedding_model=settings.embedding_model_name,
        embedding_dim=settings.embedding_dim,
        flat_chunk_words=flat.chunk_size,
        flat_chunk_overlap_words=flat.overlap,
        structured_chunk_max_words=StructureAwareChunker().max_tokens,
        retrieval_backend=settings.retrieval_backend,
        lexical_backend=settings.hybrid_lexical,
        retrieval_top_k=retrieval_k,
        aggregate_retrieval_top_k=aggregate_retrieval_k,
        rrf_k=settings.rrf_k,
        bm25_weight=settings.hybrid_bm25_weight,
        dense_weight=settings.hybrid_dense_weight,
        reranker=settings.reranker,
        reranker_model=settings.cross_encoder_model if cross_encoder else None,
        rerank_candidates=settings.rerank_candidates if cross_encoder else None,
        rerank_top_k=rerank_k,
        aggregate_rerank_top_k=aggregate_rerank_k,
        guardrail_tau=tau,
        guardrail_score_effective=score_effective,
    )


@router.get("/pipeline-config", response_model=PipelineConfigOut)
async def get_pipeline_config(caller: Caller) -> PipelineConfigOut:
    return build_pipeline_config(get_settings())
