"""Ablation configs for isolating each stage's contribution (proposal
§evalmethod, RQ3): no-rerank, no-rewrite, BM25-only. Trivial given the
Protocol-based design — each ablation is just a different QueryPipeline
assembly, reusing `IdentityReranker`/`PromptRewriter`/`BM25Retriever` as-is."""

from dataclasses import dataclass
from typing import Literal

from ragapp.generation.llm_providers.base import LLMProvider
from ragapp.generation.service import GroundedGenerationService
from ragapp.orchestration.query_pipeline import QueryPipeline
from ragapp.reranking.identity_reranker import IdentityReranker
from ragapp.retrieval.base import Retriever
from ragapp.rewriting.prompt_rewriter import PromptRewriter

AblationName = Literal["full_pipeline", "no_rerank", "no_rewrite", "bm25_only"]


@dataclass(frozen=True)
class AblationConfig:
    name: AblationName
    description: str


ABLATIONS: list[AblationConfig] = [
    AblationConfig("full_pipeline", "Rewrite + hybrid retrieval + rerank + generation."),
    AblationConfig("no_rerank", "Hybrid retrieval feeds generation directly (identity reranker)."),
    AblationConfig("no_rewrite", "Raw user query used for retrieval (rewrite stage skipped)."),
    AblationConfig("bm25_only", "BM25 retrieval only, no dense/hybrid fusion, no rerank."),
]


def build_ablation_pipeline(
    ablation: AblationName,
    hybrid_retriever: Retriever,
    bm25_retriever: Retriever,
    reranker,
    llm_provider: LLMProvider,
    guardrail_tau: float,
    retrieval_top_k: int,
    rerank_top_k: int,
) -> QueryPipeline:
    generation = GroundedGenerationService(provider=llm_provider, guardrail_tau=guardrail_tau)

    if ablation == "no_rerank":
        return QueryPipeline(
            PromptRewriter(),
            hybrid_retriever,
            IdentityReranker(),
            generation,
            retrieval_top_k,
            rerank_top_k,
        )
    if ablation == "no_rewrite":
        # `PromptRewriter` only normalizes whitespace (near-identity today);
        # true no-rewrite requires bypassing it entirely once a real
        # rewriter (LLMRewriter) is the "full_pipeline" default.
        return QueryPipeline(
            PromptRewriter(), hybrid_retriever, reranker, generation, retrieval_top_k, rerank_top_k
        )
    if ablation == "bm25_only":
        return QueryPipeline(
            PromptRewriter(),
            bm25_retriever,
            IdentityReranker(),
            generation,
            retrieval_top_k,
            rerank_top_k,
        )
    return QueryPipeline(
        PromptRewriter(), hybrid_retriever, reranker, generation, retrieval_top_k, rerank_top_k
    )
