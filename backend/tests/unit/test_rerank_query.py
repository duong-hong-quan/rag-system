import pytest

from ragapp.modules.query_pipeline.cache import NullQueryCache
from ragapp.modules.query_pipeline.pipeline import QueryPipeline
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage


class _UpperRewriter:
    async def rewrite(self, query, history=None):
        return query.upper()


class _Retriever:
    async def search(self, query, access_filter, top_k):
        return [ScoredPassage(passage_id="a", document_id="d", text="t", score=0.5, access_tag="public")]


class _RecordingReranker:
    def __init__(self) -> None:
        self.queries: list[str] = []

    async def rerank(self, query, candidates, top_k):
        self.queries.append(query)
        return candidates[:top_k]


class _Generation:
    async def generate(self, query, passages):
        from ragapp.generation.service import GenerationResult

        return GenerationResult(answer="ok", citations=[], abstained=False, confidence=1.0)

    async def stream_generate(self, query, passages):
        yield "ok", await self.generate(query, passages)


def _pipeline(reranker, mode: str) -> QueryPipeline:
    return QueryPipeline(
        _UpperRewriter(), _Retriever(), reranker, _Generation(), 5, 3,
        cache=NullQueryCache(), fixed_k=True, aggregate_boost=False, rerank_query=mode,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(("mode", "expected"), [("raw", "màn hình nào?"), ("rewritten", "MÀN HÌNH NÀO?")])
async def test_reranker_receives_configured_query_text(mode: str, expected: str) -> None:
    rr = _RecordingReranker()
    await _pipeline(rr, mode).run("màn hình nào?", AccessFilter.from_tags(["public"]))
    assert rr.queries == [expected]


@pytest.mark.asyncio
async def test_streaming_path_uses_the_same_rerank_text() -> None:
    rr = _RecordingReranker()
    async for _ in _pipeline(rr, "raw").run_stream("màn hình nào?", AccessFilter.from_tags(["public"])):
        pass
    assert rr.queries == ["màn hình nào?"]
