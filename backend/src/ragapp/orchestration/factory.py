"""Assembles a QueryPipeline from current settings. This is the single place
that decides stub-vs-real for each stage, so swapping `retrieval_backend` or
`reranker` in config never requires touching route handlers."""

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.core.config import Settings, get_settings
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.generation.llm_providers.factory import get_llm_provider
from ragapp.generation.service import GroundedGenerationService
from ragapp.orchestration.query_pipeline import QueryPipeline
from ragapp.reranking.base import Reranker
from ragapp.reranking.cross_encoder_reranker import CrossEncoderReranker
from ragapp.reranking.identity_reranker import IdentityReranker
from ragapp.retrieval.base import Retriever
from ragapp.retrieval.bm25_retriever import BM25Retriever
from ragapp.retrieval.dense_retriever import DenseRetriever
from ragapp.retrieval.hybrid_retriever import HybridRetriever
from ragapp.retrieval.stub_retriever import StubRetriever
from ragapp.rewriting.prompt_rewriter import PromptRewriter


def _build_retriever(session: AsyncSession, settings: Settings) -> Retriever:
    if settings.retrieval_backend == "stub":
        return StubRetriever()
    bm25 = BM25Retriever(session)
    dense = DenseRetriever(session, get_embedder())
    return HybridRetriever(bm25, dense, rrf_k=settings.rrf_k)


def _build_reranker(settings: Settings) -> Reranker:
    if settings.reranker == "cross_encoder":
        return CrossEncoderReranker()
    # "colbert" intentionally falls back to identity until implemented
    # (see reranking/colbert_reranker.py) rather than raising in request path.
    return IdentityReranker()


def build_query_pipeline(session: AsyncSession) -> QueryPipeline:
    settings = get_settings()
    generation = GroundedGenerationService(
        provider=get_llm_provider(), guardrail_tau=settings.guardrail_tau
    )
    return QueryPipeline(
        rewriter=PromptRewriter(),
        retriever=_build_retriever(session, settings),
        reranker=_build_reranker(settings),
        generation=generation,
        retrieval_top_k=settings.retrieval_top_k,
        rerank_top_k=settings.rerank_top_k,
    )
