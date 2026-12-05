import time
from dataclasses import dataclass, field

from ragapp.generation.service import GroundedGenerationService
from ragapp.modules.citations import Citation, build_citation
from ragapp.modules.query_pipeline.cache import TenantScopedQueryCache, query_result_cache
from ragapp.modules.query_pipeline.intent_classifier import IntentClassifier, QueryIntent
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import Retriever, ScoredPassage
from ragapp.reranking.base import Reranker
from ragapp.rewriting.base import QueryRewriter


def effective_k(
    intent: QueryIntent, retrieval_top_k: int, rerank_top_k: int, fixed_k: bool
) -> tuple[int, int]:
    """The (retrieval, rerank) k actually used for a query of this intent."""
    if fixed_k:
        return retrieval_top_k, rerank_top_k
    if intent == QueryIntent.AGGREGATE_LIST:
        return max(retrieval_top_k, 60), max(rerank_top_k, 25)
    return max(retrieval_top_k, 50), min(max(rerank_top_k, 8), 15)


@dataclass(frozen=True)
class QueryPipelineResult:
    answer: str
    citations: list[Citation]
    abstained: bool
    confidence: float
    intent: QueryIntent = QueryIntent.POINT_LOOKUP
    cache_hit: bool = False
    stage_timings_ms: dict[str, float] = field(default_factory=dict)
    verification: dict[str, float] | None = None
    # Texts of the passages handed to the generator (evaluation: RAGAS contexts).
    context_passages: list[str] = field(default_factory=list)


class QueryPipeline:
    def __init__(
        self,
        rewriter: QueryRewriter,
        retriever: Retriever,
        reranker: Reranker,
        generation: GroundedGenerationService,
        retrieval_top_k: int,
        rerank_top_k: int,
        cache: TenantScopedQueryCache | None = None,
        fixed_k: bool = False,
        aggregate_boost: bool = True,
        rerank_query: str = "rewritten",
        followup_context: bool = False,
    ) -> None:
        # `fixed_k=True` uses retrieval_top_k / rerank_top_k exactly as configured
        # (required for k-sweeps and ablations); the default keeps the production
        # intent-based widening. `aggregate_boost=False` disables the corpus-specific
        # "Master Summary" query expansion/reordering heuristic.
        self._fixed_k = fixed_k
        self._aggregate_boost = aggregate_boost
        # "raw": cross-encoder scores the user's question; "rewritten": the retrieval query.
        self._rerank_query = rerank_query
        # Follow-ups: choose the generator's passages with the previous user turn prefixed.
        # The answer/abstain decision still comes from the question alone.
        self._followup_context = followup_context
        self._rewriter = rewriter
        self._retriever = retriever
        self._reranker = reranker
        self._generation = generation
        self._retrieval_top_k = retrieval_top_k
        self._rerank_top_k = rerank_top_k
        self._intent_classifier = IntentClassifier()
        self._cache = cache if cache is not None else query_result_cache

    def _rerank_text(self, query: str, search_query: str) -> str:
        return query if self._rerank_query == "raw" else search_query

    def _effective_k(self, intent: QueryIntent) -> tuple[int, int]:
        return effective_k(intent, self._retrieval_top_k, self._rerank_top_k, self._fixed_k)

    def _build_search_query(self, intent: QueryIntent, rewritten_query: str) -> str:
        if self._aggregate_boost and intent == QueryIntent.AGGREGATE_LIST:
            return (
                f"{rewritten_query} Báo Cáo Tổng Hợp Danh Sách Công Việc Project Master "
                "Summary Complete Inventory List"
            )
        return rewritten_query

    def _prioritize_summaries(self, intent: QueryIntent, candidates: list):
        if not (self._aggregate_boost and intent == QueryIntent.AGGREGATE_LIST):
            return candidates
        summary = [c for c in candidates if "Master Summary" in c.text or "Báo Cáo Tổng Hợp" in c.text]
        return summary + [c for c in candidates if c not in summary]

    async def _followup_passages(
        self,
        intent: QueryIntent,
        query: str,
        history: list[dict[str, str]] | None,
        access_filter: AccessFilter,
        retrieval_k: int,
        rerank_k: int,
        timings: dict[str, float],
    ) -> list[ScoredPassage] | None:
        """Passages retrieved with the previous user turn prefixed, or None when the
        feature is off, there is no previous user turn, or nothing was found."""
        previous = _previous_user_turn(history)
        if not (self._followup_context and previous):
            return None
        combined = f"{previous} {query}"

        async def retrieve() -> list[ScoredPassage]:
            rewritten = await self._rewriter.rewrite(combined)
            rewritten_query = rewritten if isinstance(rewritten, str) else rewritten[0]
            search_query = self._build_search_query(intent, rewritten_query)
            candidates = await self._retriever.search(search_query, access_filter, retrieval_k)
            candidates = self._prioritize_summaries(intent, candidates)
            return await self._reranker.rerank(
                self._rerank_text(combined, search_query), candidates, rerank_k
            )

        return await _timed(timings, "followup_retrieval", retrieve()) or None

    def has_cached_result(
        self,
        query: str,
        access_filter: AccessFilter,
        conversation_history: list[dict[str, str]] | None = None,
    ) -> bool:
        """Checks whether an active tenant-scoped cache entry exists without mutating stats."""
        return self._cache.peek(query, access_filter, conversation_history)

    async def run(
        self,
        query: str,
        access_filter: AccessFilter,
        conversation_history: list[dict[str, str]] | None = None,
    ) -> QueryPipelineResult:
        cached = self._cache.get(query, access_filter, conversation_history)
        if cached is not None:
            return QueryPipelineResult(
                answer=cached.answer,
                citations=list(cached.citations),
                abstained=cached.abstained,
                confidence=cached.confidence,
                intent=cached.intent,
                cache_hit=True,
                stage_timings_ms={
                    "rewrite": 0.0,
                    "hybrid_retrieval": 0.0,
                    "rerank": 0.0,
                    "generation": 0.0,
                },
            )

        timings: dict[str, float] = {}

        # 1. Intent Classification
        intent = self._intent_classifier.classify(query)
        effective_retrieval_k, effective_rerank_k = self._effective_k(intent)

        # 2. Query Rewriting (Contextual if history present)
        rewritten = await _timed(
            timings, "rewrite", self._rewriter.rewrite(query, history=conversation_history)
        )
        rewritten_query = rewritten if isinstance(rewritten, str) else rewritten[0]

        search_query = self._build_search_query(intent, rewritten_query)

        # 3. Hybrid Retrieval
        candidates = await _timed(
            timings,
            "hybrid_retrieval",
            self._retriever.search(search_query, access_filter, effective_retrieval_k),
        )

        candidates = self._prioritize_summaries(intent, candidates)

        # 4. Reranking
        reranked = await _timed(
            timings,
            "rerank",
            self._reranker.rerank(
                self._rerank_text(query, search_query), candidates, effective_rerank_k
            ),
        )

        followup = await self._followup_passages(
            intent, query, conversation_history, access_filter,
            effective_retrieval_k, effective_rerank_k, timings,
        )

        # 5. Grounded Generation
        if followup is None:
            passages = reranked
            generation = self._generation.generate(query, reranked)
        else:
            passages = followup
            generation = self._generation.generate(query, followup, gate_passages=reranked)
        result = await _timed(timings, "generation", generation)

        self._cache.set(
            query,
            access_filter,
            conversation_history,
            answer=result.answer,
            citations=result.citations,
            abstained=result.abstained,
            confidence=result.confidence,
            intent=intent,
        )

        return QueryPipelineResult(
            answer=result.answer,
            citations=result.citations,
            abstained=result.abstained,
            confidence=result.confidence,
            intent=intent,
            cache_hit=False,
            stage_timings_ms=timings,
            verification=result.verification,
            context_passages=[p.text for p in passages],
        )

    async def run_stream(
        self,
        query: str,
        access_filter: AccessFilter,
        conversation_history: list[dict[str, str]] | None = None,
    ):
        """Asynchronous generator that yields stage updates, token chunks, and the final completion."""
        t_cache = time.perf_counter()
        cached = self._cache.get(query, access_filter, conversation_history)
        cache_lookup_ms = (time.perf_counter() - t_cache) * 1000
        if cached is not None:
            cached_citations = list(cached.citations)
            yield {
                "type": "sources",
                "sources": [c.model_dump(mode="json") for c in cached_citations],
            }
            yield {"type": "token", "content": cached.answer}
            yield {
                "type": "done",
                "answer": cached.answer,
                "citations": cached_citations,
                "abstained": cached.abstained,
                "confidence": cached.confidence,
                "intent": cached.intent,
                "cache_hit": True,
                "stage_timings_ms": {
                    "cache_lookup": cache_lookup_ms,
                    "rewrite": 0.0,
                    "hybrid_retrieval": 0.0,
                    "rerank": 0.0,
                    "generation": 0.0,
                },
            }
            return

        timings: dict[str, float] = {}

        # Stage 1: Intent
        yield {"type": "stage", "stage": "intent", "message": "Analyzing query intent..."}
        t0 = time.perf_counter()
        intent = self._intent_classifier.classify(query)
        timings["intent"] = (time.perf_counter() - t0) * 1000

        effective_retrieval_k, effective_rerank_k = self._effective_k(intent)

        # Stage 2: Rewrite
        yield {"type": "stage", "stage": "rewrite", "message": "Contextualizing search query..."}
        rewritten = await _timed(
            timings, "rewrite", self._rewriter.rewrite(query, history=conversation_history)
        )
        rewritten_query = rewritten if isinstance(rewritten, str) else rewritten[0]

        search_query = self._build_search_query(intent, rewritten_query)

        # Stage 3: Retrieval
        yield {"type": "stage", "stage": "hybrid_retrieval", "message": "Searching knowledge base..."}
        candidates = await _timed(
            timings,
            "hybrid_retrieval",
            self._retriever.search(search_query, access_filter, effective_retrieval_k),
        )

        candidates = self._prioritize_summaries(intent, candidates)

        # Stage 4: Rerank
        yield {"type": "stage", "stage": "rerank", "message": "Ranking relevant passages..."}
        reranked = await _timed(
            timings,
            "rerank",
            self._reranker.rerank(
                self._rerank_text(query, search_query), candidates, effective_rerank_k
            ),
        )

        followup = await self._followup_passages(
            intent, query, conversation_history, access_filter,
            effective_retrieval_k, effective_rerank_k, timings,
        )
        passages = reranked if followup is None else followup

        # Candidate sources, numbered exactly as in the prompt, so the UI can show
        # (and resolve [n] markers against) evidence before generation finishes.
        yield {
            "type": "sources",
            "sources": [
                build_citation(i, passage).model_dump(mode="json")
                for i, passage in enumerate(passages, start=1)
            ],
        }

        # Stage 5: Generation Stream
        yield {"type": "stage", "stage": "generation", "message": "Synthesizing answer with citations..."}
        t_gen_start = time.perf_counter()
        final_gen_result = None

        if followup is None:
            stream = self._generation.stream_generate(query, reranked)
        else:
            stream = self._generation.stream_generate(query, followup, gate_passages=reranked)
        async for token, res in stream:
            if token is not None:
                yield {"type": "token", "content": token}
            if res is not None:
                final_gen_result = res

        timings["generation"] = (time.perf_counter() - t_gen_start) * 1000

        if final_gen_result:
            self._cache.set(
                query,
                access_filter,
                conversation_history,
                answer=final_gen_result.answer,
                citations=final_gen_result.citations,
                abstained=final_gen_result.abstained,
                confidence=final_gen_result.confidence,
                intent=intent,
            )
            yield {
                "type": "done",
                "answer": final_gen_result.answer,
                "citations": final_gen_result.citations,
                "abstained": final_gen_result.abstained,
                "confidence": final_gen_result.confidence,
                "intent": intent,
                "cache_hit": False,
                "stage_timings_ms": timings,
            }



def _previous_user_turn(history: list[dict[str, str]] | None) -> str:
    for message in reversed(history or []):
        content = (message.get("content") or "").strip()
        if message.get("role") == "user" and content:
            return content
    return ""


async def _timed(timings: dict[str, float], stage: str, coro):
    start = time.perf_counter()
    result = await coro
    timings[stage] = (time.perf_counter() - start) * 1000
    return result
