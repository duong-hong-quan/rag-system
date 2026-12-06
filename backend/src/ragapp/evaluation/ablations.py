"""Ablation arms for isolating each stage's contribution (proposal §evalmethod,
RQ3). Every arm is assembled from the PRODUCTION `QueryPipeline`
(`ragapp.modules.query_pipeline.pipeline`) with the cache disabled, exact k
(`fixed_k=True`) and the corpus-specific aggregate boost off, so ablation
results describe the deployed system and are reproducible."""

from dataclasses import dataclass
from typing import Literal

from ragapp.core.config import get_settings
from ragapp.evaluation.stats import CI  # noqa: F401  (re-exported for report code)
from ragapp.generation.service import GroundedGenerationService
from ragapp.modules.generation.base import LLMProvider
from ragapp.modules.query_pipeline.cache import NullQueryCache
from ragapp.modules.query_pipeline.pipeline import QueryPipeline
from ragapp.modules.retrieval.base import Retriever
from ragapp.reranking.base import Reranker
from ragapp.reranking.identity_reranker import IdentityReranker
from ragapp.rewriting.base import QueryRewriter
from ragapp.rewriting.llm_rewriter import LLMRewriter
from ragapp.rewriting.prompt_rewriter import NoOpRewriter, PromptRewriter

AblationName = Literal[
    "full_pipeline",
    "no_rerank",
    "no_rewrite",
    "llm_rewrite",
    "bm25_only",
    "dense_only",
    "naive_rag",
]


@dataclass(frozen=True)
class AblationConfig:
    name: AblationName
    description: str


ABLATIONS: list[AblationConfig] = [
    AblationConfig("full_pipeline", "Prompt rewrite + hybrid retrieval + rerank + guarded generation."),
    AblationConfig("no_rerank", "Hybrid retrieval feeds generation directly (identity reranker)."),
    AblationConfig("no_rewrite", "Raw user query (NoOpRewriter) + hybrid + rerank."),
    AblationConfig("llm_rewrite", "LLM query rewrite + hybrid + rerank."),
    AblationConfig("bm25_only", "Lexical retrieval only, no fusion, no rerank."),
    AblationConfig("dense_only", "Dense retrieval only, no fusion, no rerank."),
    AblationConfig("naive_rag", "Baseline: raw query, dense retrieval, no rerank (guardrail kept)."),
]


def build_ablation_pipeline(
    ablation: AblationName,
    *,
    hybrid_retriever: Retriever,
    bm25_retriever: Retriever,
    dense_retriever: Retriever,
    reranker: Reranker,
    llm_provider: LLMProvider,
    guardrail_tau: float,
    retrieval_top_k: int,
    rerank_top_k: int,
    rewrite_provider: LLMProvider | None = None,
) -> QueryPipeline:
    generation = GroundedGenerationService(provider=llm_provider, guardrail_tau=guardrail_tau)
    identity = IdentityReranker()
    prompt: QueryRewriter = PromptRewriter()
    noop: QueryRewriter = NoOpRewriter()

    arms: dict[str, tuple[QueryRewriter, Retriever, Reranker]] = {
        "full_pipeline": (prompt, hybrid_retriever, reranker),
        "no_rerank": (prompt, hybrid_retriever, identity),
        "no_rewrite": (noop, hybrid_retriever, reranker),
        "llm_rewrite": (LLMRewriter(rewrite_provider or llm_provider), hybrid_retriever, reranker),
        "bm25_only": (prompt, bm25_retriever, identity),
        "dense_only": (prompt, dense_retriever, identity),
        "naive_rag": (noop, dense_retriever, identity),
    }
    if ablation not in arms:
        raise ValueError(f"Unknown ablation: {ablation}")
    rewriter, retriever, rerank = arms[ablation]
    return QueryPipeline(
        rewriter,
        retriever,
        rerank,
        generation,
        retrieval_top_k,
        rerank_top_k,
        cache=NullQueryCache(),
        fixed_k=True,
        aggregate_boost=False,
        rerank_query=get_settings().rerank_query,
        followup_context=get_settings().followup_context,
    )
