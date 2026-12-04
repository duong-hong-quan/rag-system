import pytest

from ragapp.core.config import Settings
from ragapp.generation.service import GroundedGenerationService
from ragapp.modules.query_pipeline.cache import NullQueryCache
from ragapp.modules.query_pipeline.pipeline import QueryPipeline
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage

HISTORY = [
    {"role": "user", "content": "migration tool"},
    {"role": "assistant", "content": "sql-migrate"},
]
FOLLOWUP = "which command?"


def _passage(pid: str, score: float) -> ScoredPassage:
    return ScoredPassage(
        passage_id=pid, document_id="d", text=f"text {pid}", score=score,
        access_tag="public", source_retriever="cross_encoder",
    )


class _Rewriter:
    async def rewrite(self, query, history=None):
        return query


class _Retriever:
    """Returns a different passage when the previous turn is part of the query."""

    def __init__(self, plain: float, combined: float) -> None:
        self.plain, self.combined = plain, combined
        self.queries: list[str] = []
        self.filters: list[AccessFilter] = []

    async def search(self, query, access_filter, top_k):
        self.queries.append(query)
        self.filters.append(access_filter)
        if "migration tool" in query:
            return [_passage("combined", self.combined)]
        return [_passage("plain", self.plain)]


class _Reranker:
    async def rerank(self, query, candidates, top_k):
        return candidates[:top_k]


class _Provider:
    def __init__(self) -> None:
        self.prompts: list[str] = []

    async def complete(self, prompt, **opts):
        self.prompts.append(prompt)
        return "answer [1]"


def _build(retriever, provider, enabled: bool) -> QueryPipeline:
    return QueryPipeline(
        _Rewriter(), retriever, _Reranker(),
        GroundedGenerationService(provider=provider, guardrail_tau=0.6),
        5, 3, cache=NullQueryCache(), fixed_k=True, aggregate_boost=False,
        rerank_query="raw", followup_context=enabled,
    )


ACCESS = AccessFilter.from_tags(["public"])


@pytest.mark.asyncio
async def test_followup_answers_from_passages_found_with_the_previous_turn() -> None:
    retriever, provider = _Retriever(plain=2.0, combined=2.0), _Provider()
    result = await _build(retriever, provider, True).run(FOLLOWUP, ACCESS, HISTORY)
    assert retriever.queries == [FOLLOWUP, f"migration tool {FOLLOWUP}"]
    assert retriever.filters == [ACCESS, ACCESS]
    assert result.context_passages == ["text combined"]
    assert "text combined" in provider.prompts[0] and "text plain" not in provider.prompts[0]
    assert "followup_retrieval" in result.stage_timings_ms


@pytest.mark.asyncio
async def test_question_alone_still_decides_abstention() -> None:
    # sigmoid(-2) is below tau although the combined query's passage scores high.
    provider = _Provider()
    result = await _build(_Retriever(plain=-2.0, combined=5.0), provider, True).run(
        FOLLOWUP, ACCESS, HISTORY
    )
    assert result.abstained and not provider.prompts


@pytest.mark.asyncio
async def test_low_scoring_combined_passage_does_not_cause_abstention() -> None:
    result = await _build(_Retriever(plain=2.0, combined=-5.0), _Provider(), True).run(
        FOLLOWUP, ACCESS, HISTORY
    )
    assert not result.abstained


@pytest.mark.asyncio
@pytest.mark.parametrize(("enabled", "history"), [(False, HISTORY), (True, None), (True, [])])
async def test_single_retrieval_when_off_or_without_history(enabled, history) -> None:
    retriever = _Retriever(plain=2.0, combined=2.0)
    result = await _build(retriever, _Provider(), enabled).run(FOLLOWUP, ACCESS, history)
    assert retriever.queries == [FOLLOWUP]
    assert result.context_passages == ["text plain"]
    assert "followup_retrieval" not in result.stage_timings_ms


@pytest.mark.asyncio
@pytest.mark.parametrize(("plain", "abstains"), [(2.0, False), (-2.0, True)])
async def test_streaming_matches_the_blocking_path(plain, abstains) -> None:
    pipeline = _build(_Retriever(plain=plain, combined=2.0), _Provider(), True)
    events = [e async for e in pipeline.run_stream(FOLLOWUP, ACCESS, HISTORY)]
    sources = next(e for e in events if e["type"] == "sources")["sources"]
    done = events[-1]
    assert done["abstained"] is abstains
    assert [s["passage_id"] for s in sources] == ["combined"]


def test_enabled_in_the_default_settings() -> None:
    assert Settings.model_fields["followup_context"].default is True
