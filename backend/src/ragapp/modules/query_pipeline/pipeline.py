import time
from dataclasses import dataclass, field

from ragapp.generation.service import GroundedGenerationService
from ragapp.modules.query_pipeline.citation_mapper import Citation
from ragapp.modules.query_pipeline.intent_classifier import IntentClassifier, QueryIntent
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import Retriever
from ragapp.reranking.base import Reranker
from ragapp.rewriting.base import QueryRewriter


@dataclass(frozen=True)
class QueryPipelineResult:
    answer: str
    citations: list[Citation]
    abstained: bool
    confidence: float
    intent: QueryIntent = QueryIntent.POINT_LOOKUP
    stage_timings_ms: dict[str, float] = field(default_factory=dict)


class QueryPipeline:
    def __init__(
        self,
        rewriter: QueryRewriter,
        retriever: Retriever,
        reranker: Reranker,
        generation: GroundedGenerationService,
        retrieval_top_k: int,
        rerank_top_k: int,
    ) -> None:
        self._rewriter = rewriter
        self._retriever = retriever
        self._reranker = reranker
        self._generation = generation
        self._retrieval_top_k = retrieval_top_k
        self._rerank_top_k = rerank_top_k
        self._intent_classifier = IntentClassifier()

    async def run(self, query: str, access_filter: AccessFilter) -> QueryPipelineResult:
        timings: dict[str, float] = {}

        # 1. Intent Classification
        intent = self._intent_classifier.classify(query)
        if intent == QueryIntent.AGGREGATE_LIST:
            effective_retrieval_k = max(self._retrieval_top_k, 60)
            effective_rerank_k = max(self._rerank_top_k, 25)
        else:
            effective_retrieval_k = min(self._retrieval_top_k, 25)
            effective_rerank_k = min(self._rerank_top_k, 5)

        # 2. Query Rewriting
        rewritten = await _timed(timings, "rewrite", self._rewriter.rewrite(query))
        rewritten_query = rewritten if isinstance(rewritten, str) else rewritten[0]

        if intent == QueryIntent.AGGREGATE_LIST:
            search_query = f"{rewritten_query} Báo Cáo Tổng Hợp Danh Sách Công Việc Project Master Summary Complete Inventory List"
        else:
            search_query = rewritten_query

        # 3. Hybrid Retrieval
        candidates = await _timed(
            timings,
            "hybrid_retrieval",
            self._retriever.search(search_query, access_filter, effective_retrieval_k),
        )

        # For AGGREGATE_LIST queries, ensure Master Summary chunks are prioritized at position #1
        if intent == QueryIntent.AGGREGATE_LIST:
            summary_candidates = [
                c for c in candidates if "Master Summary" in c.text or "Báo Cáo Tổng Hợp" in c.text
            ]
            other_candidates = [
                c for c in candidates if c not in summary_candidates
            ]
            candidates = summary_candidates + other_candidates

        # 4. Reranking
        reranked = await _timed(
            timings,
            "rerank",
            self._reranker.rerank(search_query, candidates, effective_rerank_k),
        )


        # 5. Grounded Generation
        result = await _timed(
            timings, "generation", self._generation.generate(query, reranked)
        )

        return QueryPipelineResult(
            answer=result.answer,
            citations=result.citations,
            abstained=result.abstained,
            confidence=result.confidence,
            intent=intent,
            stage_timings_ms=timings,
        )


async def _timed(timings: dict[str, float], stage: str, coro):
    start = time.perf_counter()
    result = await coro
    timings[stage] = (time.perf_counter() - start) * 1000
    return result
