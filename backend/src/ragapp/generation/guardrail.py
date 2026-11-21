"""Deprecated import path — the single implementation lives in
`ragapp.modules.query_pipeline.guardrail`."""

from ragapp.modules.query_pipeline.guardrail import (
    MAX_RRF_SCORE,
    GuardrailDecision,
    evaluate_guardrail,
)

__all__ = ["MAX_RRF_SCORE", "GuardrailDecision", "evaluate_guardrail"]
