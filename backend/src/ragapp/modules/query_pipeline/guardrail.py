from dataclasses import dataclass

from ragapp.modules.retrieval.base import ScoredPassage


@dataclass(frozen=True)
class GuardrailDecision:
    should_abstain: bool
    confidence: float


MAX_RRF_SCORE = 2.0 / 61.0


def evaluate_guardrail(passages: list[ScoredPassage], tau: float) -> GuardrailDecision:
    if not passages:
        return GuardrailDecision(should_abstain=True, confidence=0.0)

    top_score = passages[0].score
    if top_score <= 0.1:
        normalized_confidence = min(1.0, top_score / MAX_RRF_SCORE)
    else:
        normalized_confidence = min(1.0, max(0.0, top_score))

    should_abstain = top_score < tau
    return GuardrailDecision(should_abstain=should_abstain, confidence=normalized_confidence)
