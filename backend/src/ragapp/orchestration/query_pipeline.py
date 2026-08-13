"""Wires rewrite -> hybrid retrieval -> re-rank -> guardrail -> generation
(proposal §sequence). Per-stage timing is recorded on every call so the P95
<= 6s budget (O4) can be validated against the indicative per-stage numbers
in the proposal's sequence diagram, not just the end-to-end total.
"""

import time
from dataclasses import dataclass, field

from ragapp.generation.citation_mapper import Citation
from ragapp.generation.service import GroundedGenerationService
from ragapp.reranking.base import Reranker
from ragapp.retrieval.access_filter import AccessFilter
from ragapp.retrieval.base import Retriever
from ragapp.rewriting.base import QueryRewriter


@dataclass(frozen=True)
class QueryPipelineResult:
    answer: str
    citations: list[Citation]
    abstained: bool
    confidence: float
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

    async def run(self, query: str, access_filter: AccessFilter) -> QueryPipelineResult:
        timings: dict[str, float] = {}

        rewritten = await _timed(timings, "rewrite", self._rewriter.rewrite(query))
        rewritten_query = rewritten if isinstance(rewritten, str) else rewritten[0]

        candidates = await _timed(
            timings,
            "hybrid_retrieval",
            self._retriever.search(rewritten_query, access_filter, self._retrieval_top_k),
        )

        reranked = await _timed(
            timings,
            "rerank",
            self._reranker.rerank(rewritten_query, candidates, self._rerank_top_k),
        )

        result = await _timed(
            timings, "generation", self._generation.generate(query, reranked)
        )

        return QueryPipelineResult(
            answer=result.answer,
            citations=result.citations,
            abstained=result.abstained,
            confidence=result.confidence,
            stage_timings_ms=timings,
        )


async def _timed(timings: dict[str, float], stage: str, coro):
    start = time.perf_counter()
    result = await coro
    timings[stage] = (time.perf_counter() - start) * 1000
    return result
