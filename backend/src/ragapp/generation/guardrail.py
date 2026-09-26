"""Confidence guardrail: abstain instead of fabricating when the top re-ranked
score is below a calibrated threshold tau (proposal §components). Pure
function so the evaluation harness can sweep tau against abstention
precision/recall without touching the generation service.

`guardrail_tau` in core.config is an UNCALIBRATED placeholder — do not treat
its default as meaningful until the eval harness has swept it against the
labelled set (plan §5)."""

import math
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

    top = passages[0]
    top_score = top.score

    # Check if the score is from a Cross-Encoder (raw logits, can be negative or > 1.0)
    if top.source_retriever == "cross_encoder" or top_score < 0.0:
        clamped = max(-20.0, min(20.0, top_score))
        sigmoid_score = 1.0 / (1.0 + math.exp(-clamped))
        normalized_confidence = round(sigmoid_score, 4)
        effective_tau = tau if tau >= 0.05 else 0.15
        should_abstain = normalized_confidence < effective_tau
        return GuardrailDecision(should_abstain=should_abstain, confidence=normalized_confidence)

    # Standard RRF score normalization (< 0.05 scale)
    if 0.0 <= top_score <= 0.05:
        normalized_confidence = min(1.0, max(0.0, top_score / MAX_RRF_SCORE))
    else:
        normalized_confidence = min(1.0, max(0.0, top_score))

    # Determine abstention: if tau is on the normalized scale (>= 0.05), evaluate against
    # normalized_confidence; if tau is on the raw RRF scale (< 0.05), evaluate against top_score.
    if tau >= 0.05:
        should_abstain = normalized_confidence < tau
    else:
        should_abstain = top_score < tau
    return GuardrailDecision(should_abstain=should_abstain, confidence=round(normalized_confidence, 4))
