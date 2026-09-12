"""Confidence guardrail: abstain instead of fabricating when the top re-ranked
score is below a calibrated threshold tau (proposal §components). Pure
function so the evaluation harness can sweep tau against abstention
precision/recall without touching the generation service.

`guardrail_tau` in core.config is an UNCALIBRATED placeholder — do not treat
its default as meaningful until the eval harness has swept it against the
labelled set (plan §5)."""

from dataclasses import dataclass

from ragapp.retrieval.base import ScoredPassage


@dataclass(frozen=True)
class GuardrailDecision:
    should_abstain: bool
    confidence: float


MAX_RRF_SCORE = 2.0 / 61.0  # ~0.032786885 for top-1 in BM25 + Dense RRF fusion


def evaluate_guardrail(passages: list[ScoredPassage], tau: float) -> GuardrailDecision:
    if not passages:
        return GuardrailDecision(should_abstain=True, confidence=0.0)

    top_score = passages[0].score
    # Normalize RRF scores (< 0.1 scale) to 0.0 - 1.0 confidence range for UI & eval
    if top_score <= 0.1:
        normalized_confidence = min(1.0, top_score / MAX_RRF_SCORE)
    else:
        normalized_confidence = min(1.0, max(0.0, top_score))

    should_abstain = top_score < tau
    return GuardrailDecision(should_abstain=should_abstain, confidence=normalized_confidence)
