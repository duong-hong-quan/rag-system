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


def test_proceeds_high_rrf_score_with_standard_tau():
    # Top-1 in both BM25 and Dense with k=60 gives ~0.0328 score
    # With standard tau = 0.15, this should proceed because normalized confidence is ~0.915
    decision = evaluate_guardrail([_passage(0.030)], tau=0.15)
    assert decision.should_abstain is False
    assert decision.confidence > 0.90


def test_abstains_low_rrf_score_with_raw_tau():
    # With raw tau = 0.015, score 0.008 should abstain
    decision = evaluate_guardrail([_passage(0.008)], tau=0.015)
    assert decision.should_abstain is True

