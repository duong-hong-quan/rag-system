from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.core.config import Settings, get_settings
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.generation.service import GroundedGenerationService
from ragapp.modules.generation.factory import get_llm_provider
from ragapp.modules.query_pipeline.pipeline import QueryPipeline
from ragapp.modules.retrieval.base import Retriever
from ragapp.modules.retrieval.bm25_retriever import BM25Retriever
from ragapp.modules.retrieval.dense_retriever import DenseRetriever
from ragapp.modules.retrieval.hybrid_retriever import HybridRetriever
from ragapp.modules.retrieval.stub_retriever import StubRetriever
from ragapp.reranking.base import Reranker
from ragapp.reranking.cross_encoder_reranker import CrossEncoderReranker
from ragapp.reranking.identity_reranker import IdentityReranker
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
