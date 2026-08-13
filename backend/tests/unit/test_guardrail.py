from ragapp.generation.guardrail import evaluate_guardrail
from ragapp.retrieval.base import ScoredPassage


def _passage(score: float) -> ScoredPassage:
    return ScoredPassage(
        passage_id="p", document_id="d", text="t", score=score, access_tag="public"
    )


def test_abstains_below_threshold():
    decision = evaluate_guardrail([_passage(0.2)], tau=0.35)
    assert decision.should_abstain is True
    assert decision.confidence == 0.2


def test_proceeds_at_or_above_threshold():
    decision = evaluate_guardrail([_passage(0.5)], tau=0.35)
    assert decision.should_abstain is False


def test_abstains_with_no_passages():
    decision = evaluate_guardrail([], tau=0.35)
    assert decision.should_abstain is True
    assert decision.confidence == 0.0
