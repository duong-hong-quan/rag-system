import pytest

from ragapp.core.config import get_settings
from ragapp.modules.citations.mapper import normalize_score
from ragapp.modules.query_pipeline.guardrail import evaluate_guardrail
from ragapp.modules.retrieval.base import ScoredPassage


def _passage(score: float) -> ScoredPassage:
    return ScoredPassage(
        passage_id="p", document_id="d", text="t", score=score, access_tag="public"
    )


def test_abstains_below_threshold():
    decision = evaluate_guardrail([_passage(0.01)], tau=0.35)
    assert decision.should_abstain is True


def test_proceeds_at_or_above_threshold():
    decision = evaluate_guardrail([_passage(0.5)], tau=0.35)
    assert decision.should_abstain is False


def test_abstains_with_no_passages():
    decision = evaluate_guardrail([], tau=0.35)
    assert decision.should_abstain is True
    assert decision.confidence == 0.0


@pytest.fixture
def rrf_config(monkeypatch: pytest.MonkeyPatch):
    def set_config(k: int, w_bm25: float, w_dense: float) -> None:
        monkeypatch.setenv("RAGAPP_RRF_K", str(k))
        monkeypatch.setenv("RAGAPP_HYBRID_BM25_WEIGHT", str(w_bm25))
        monkeypatch.setenv("RAGAPP_HYBRID_DENSE_WEIGHT", str(w_dense))
        get_settings.cache_clear()

    yield set_config
    get_settings.cache_clear()


def test_proceeds_high_rrf_score_with_standard_tau(rrf_config):
    # k=60, unit weights: rank 1 in both lists gives 2/61 ~= 0.0328; 0.030 normalises to ~0.915
    rrf_config(60, 1.0, 1.0)
    decision = evaluate_guardrail([_passage(0.030)], tau=0.15)
    assert decision.should_abstain is False
    assert decision.confidence > 0.90


def test_confidence_normalises_against_configured_rrf_maximum(rrf_config):
    # k=20, weights 1.0/0.5: maximum is 1.5/21 ~= 0.0714. Rank 1 in both lists must read as 1.0,
    # not fall through to the raw-score branch (regression: legacy 0.05 cut-off gave ~0.07).
    rrf_config(20, 1.0, 0.5)
    decision = evaluate_guardrail([_passage(1.5 / 21)], tau=0.15)
    assert decision.confidence == 1.0
    assert decision.should_abstain is False
    assert normalize_score(1.5 / 21) == 1.0
    assert normalize_score(0.75 / 21) == 0.5


def test_abstains_low_rrf_score_with_raw_tau():
    # With raw tau = 0.015, score 0.008 should abstain
    decision = evaluate_guardrail([_passage(0.008)], tau=0.015)
    assert decision.should_abstain is True

