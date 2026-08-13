"""Grounded generation service: prompt -> LLM -> citation-mapped answer, with
the guardrail short-circuiting to an abstention response instead of calling
the generator when confidence is too low (proposal §sequence)."""

from dataclasses import dataclass

from ragapp.generation.citation_mapper import Citation, map_citations
from ragapp.generation.guardrail import evaluate_guardrail
from ragapp.generation.llm_providers.base import LLMProvider
from ragapp.generation.prompt_builder import build_prompt
from ragapp.retrieval.base import ScoredPassage

_ABSTENTION_MESSAGE = (
    "I don't have strong enough supporting evidence in the corpus to answer this "
    "confidently, so I'm abstaining rather than guessing."
)


@dataclass(frozen=True)
class GenerationResult:
    answer: str
    citations: list[Citation]
    abstained: bool
    confidence: float


class GroundedGenerationService:
    def __init__(self, provider: LLMProvider, guardrail_tau: float) -> None:
        self._provider = provider
        self._tau = guardrail_tau

    async def generate(self, query: str, passages: list[ScoredPassage]) -> GenerationResult:
        decision = evaluate_guardrail(passages, self._tau)
        if decision.should_abstain:
            return GenerationResult(
                answer=_ABSTENTION_MESSAGE,
                citations=[],
                abstained=True,
                confidence=decision.confidence,
            )

        prompt = build_prompt(query, passages)
        answer_text = await self._provider.complete(prompt)
        citations = map_citations(answer_text, passages)
        return GenerationResult(
            answer=answer_text, citations=citations, abstained=False, confidence=decision.confidence
        )
