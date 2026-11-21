import math
from dataclasses import dataclass

from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.fusion import configured_max_fused_score


@dataclass(frozen=True)
class GuardrailDecision:
    should_abstain: bool
    confidence: float


# Legacy constant (k=60, unit weights); kept for import compatibility only.
MAX_RRF_SCORE = 2.0 / 61.0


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

    # RRF fusion score: normalise against the maximum reachable with the configured k/weights
    # (0.033 at k=60 with unit weights, 0.071 at k=20 with weights 1.0/0.5).
    max_rrf = configured_max_fused_score()
    if 0.0 <= top_score <= max_rrf:
        normalized_confidence = min(1.0, max(0.0, top_score / max_rrf))
    else:
        normalized_confidence = min(1.0, max(0.0, top_score))

    # Determine abstention: if tau is on the normalized scale (>= 0.05), evaluate against
    # normalized_confidence; if tau is on the raw RRF scale (< 0.05), evaluate against top_score.
    if tau >= 0.05:
        should_abstain = normalized_confidence < tau
    else:
        should_abstain = top_score < tau
    return GuardrailDecision(should_abstain=should_abstain, confidence=round(normalized_confidence, 4))
