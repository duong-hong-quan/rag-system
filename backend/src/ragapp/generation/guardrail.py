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


def evaluate_guardrail(passages: list[ScoredPassage], tau: float) -> GuardrailDecision:
    top_score = passages[0].score if passages else 0.0
    return GuardrailDecision(should_abstain=top_score < tau, confidence=top_score)
