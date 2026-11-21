import pytest

from ragapp.evaluation.ablations import ABLATIONS, build_ablation_pipeline
from ragapp.modules.generation.stub_provider import StubLLMProvider
from ragapp.modules.query_pipeline.cache import NullQueryCache
from ragapp.modules.query_pipeline.intent_classifier import QueryIntent
from ragapp.modules.query_pipeline.pipeline import QueryPipeline
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.reranking.identity_reranker import IdentityReranker
from ragapp.rewriting.prompt_rewriter import NoOpRewriter


def _passage(pid: str, text: str = "t") -> ScoredPassage:
    return ScoredPassage(
        passage_id=pid, document_id="d", text=text, score=0.5, access_tag="public"
    )


class _RecordingRetriever:
    def __init__(self, passages=None):
        self.calls: list[tuple[str, int]] = []
        self._passages = passages or [_passage("a")]

    async def search(self, query, access_filter, top_k):
        self.calls.append((query, top_k))
        return list(self._passages)


class _Generation:
    async def generate(self, query, passages):
        from ragapp.generation.service import GenerationResult

        return GenerationResult(answer="ok", citations=[], abstained=False, confidence=1.0)


def _pipeline(retriever, **kw):
    return QueryPipeline(
        NoOpRewriter(),
        retriever,
        IdentityReranker(),
        _Generation(),
        7,
        3,
        cache=NullQueryCache(),
        **kw,
    )


@pytest.mark.asyncio
async def test_fixed_k_uses_configured_values_exactly():
    r = _RecordingRetriever()
    pipe = _pipeline(r, fixed_k=True)
    assert pipe._effective_k(QueryIntent.POINT_LOOKUP) == (7, 3)
    assert pipe._effective_k(QueryIntent.AGGREGATE_LIST) == (7, 3)
    await pipe.run("what is the policy?", AccessFilter.from_tags(["public"]))
    assert r.calls[0][1] == 7


def test_default_k_policy_still_widens_for_production():
    pipe = _pipeline(_RecordingRetriever())
    assert pipe._effective_k(QueryIntent.POINT_LOOKUP) == (50, 8)
    assert pipe._effective_k(QueryIntent.AGGREGATE_LIST) == (60, 25)


@pytest.mark.asyncio
async def test_aggregate_boost_can_be_disabled():
    access = AccessFilter.from_tags(["public"])
    on = _RecordingRetriever()
    off = _RecordingRetriever()
    await _pipeline(on, aggregate_boost=True).run("liệt kê tất cả công việc", access)
    await _pipeline(off, aggregate_boost=False).run("liệt kê tất cả công việc", access)
    assert "Master Summary" in on.calls[0][0]
    assert off.calls[0][0] == "liệt kê tất cả công việc"


@pytest.mark.asyncio
async def test_null_cache_never_serves_cached_result():
    r = _RecordingRetriever()
    pipe = _pipeline(r)
    access = AccessFilter.from_tags(["public"])
    await pipe.run("same question", access)
    second = await pipe.run("same question", access)
    assert second.cache_hit is False
    assert len(r.calls) == 2


@pytest.mark.asyncio
async def test_no_rewrite_ablation_really_bypasses_rewriter():
    r = _RecordingRetriever()
    kw = dict(
        hybrid_retriever=r,
        bm25_retriever=r,
        dense_retriever=r,
        reranker=IdentityReranker(),
        llm_provider=StubLLMProvider(),
        guardrail_tau=0.0,
        retrieval_top_k=5,
        rerank_top_k=3,
    )
    raw = "  Messy   QUERY  "
    await build_ablation_pipeline("no_rewrite", **kw).run(raw, AccessFilter.from_tags(["public"]))
    assert r.calls[-1][0] == raw  # PromptRewriter would have normalised whitespace/case


def test_every_declared_ablation_builds():
    r = _RecordingRetriever()
    for ab in ABLATIONS:
        pipe = build_ablation_pipeline(
            ab.name,
            hybrid_retriever=r,
            bm25_retriever=r,
            dense_retriever=r,
            reranker=IdentityReranker(),
            llm_provider=StubLLMProvider(),
            guardrail_tau=0.0,
            retrieval_top_k=5,
            rerank_top_k=3,
        )
        assert pipe._fixed_k is True and pipe._aggregate_boost is False
