from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.core.config import Settings, get_settings
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.generation.service import GroundedGenerationService
from ragapp.modules.citations.verifier import LexicalSupportJudge, LLMSupportJudge, SupportJudge
from ragapp.modules.generation.factory import get_llm_provider
from ragapp.modules.query_pipeline.pipeline import QueryPipeline
from ragapp.modules.retrieval.base import Retriever
from ragapp.modules.retrieval.dense_retriever import DenseRetriever
from ragapp.modules.retrieval.hybrid_retriever import HybridRetriever
from ragapp.modules.retrieval.lexical_factory import build_lexical_retriever
from ragapp.modules.retrieval.stub_retriever import StubRetriever
from ragapp.reranking.base import Reranker
from ragapp.reranking.cross_encoder_reranker import CrossEncoderReranker
from ragapp.reranking.identity_reranker import IdentityReranker
from ragapp.rewriting.base import QueryRewriter
from ragapp.rewriting.llm_rewriter import LLMRewriter
from ragapp.rewriting.prompt_rewriter import NoOpRewriter, PromptRewriter


def _build_retriever(session: AsyncSession, settings: Settings) -> Retriever:
    if settings.retrieval_backend == "stub":
        return StubRetriever()
    bm25 = build_lexical_retriever(session, settings.hybrid_lexical)
    dense = DenseRetriever(session, get_embedder())
    return HybridRetriever(
        bm25,
        dense,
        rrf_k=settings.rrf_k,
        bm25_weight=settings.hybrid_bm25_weight,
        dense_weight=settings.hybrid_dense_weight,
    )


def _build_reranker(settings: Settings) -> Reranker:
    if settings.reranker == "cross_encoder":
        return CrossEncoderReranker(
            settings.cross_encoder_model,
            max_candidates=settings.rerank_candidates,
            max_length=settings.cross_encoder_max_length,
        )
    if settings.reranker == "colbert":
        raise NotImplementedError(
            "RAGAPP_RERANKER=colbert is not implemented; use 'cross_encoder' or 'identity'."
        )
    return IdentityReranker()


def _build_rewriter(settings: Settings) -> QueryRewriter:
    if settings.rewriter == "none":
        return NoOpRewriter()
    if settings.rewriter == "llm":
        return LLMRewriter(get_llm_provider())
    return PromptRewriter()


def _build_verifier(settings: Settings) -> SupportJudge | None:
    if settings.citation_verify == "lexical":
        return LexicalSupportJudge()
    if settings.citation_verify == "llm":
        return LLMSupportJudge(get_llm_provider())
    return None


def build_query_pipeline(session: AsyncSession) -> QueryPipeline:
    settings = get_settings()
    generation = GroundedGenerationService(
        provider=get_llm_provider(),
        guardrail_tau=settings.guardrail_tau,
        verifier=_build_verifier(settings),
        verify_action=settings.citation_verify_action,
    )
    return QueryPipeline(
        rewriter=_build_rewriter(settings),
        retriever=_build_retriever(session, settings),
        reranker=_build_reranker(settings),
        generation=generation,
        retrieval_top_k=settings.retrieval_top_k,
        rerank_top_k=settings.rerank_top_k,
        fixed_k=settings.pipeline_fixed_k,
        aggregate_boost=settings.aggregate_boost_enabled,
        rerank_query=settings.rerank_query,
        followup_context=settings.followup_context,
    )
