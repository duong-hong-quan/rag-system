"""Grounded generation service: prompt -> LLM -> citation-mapped answer, with
the guardrail short-circuiting to an abstention response instead of calling
the generator when confidence is too low (proposal §sequence)."""

from collections.abc import AsyncIterator
from dataclasses import dataclass

from ragapp.generation.guardrail import evaluate_guardrail
from ragapp.generation.llm_providers.base import LLMProvider
from ragapp.modules.citations import Citation, map_citations, normalize_answer_markers
from ragapp.modules.generation.prompt_builder import build_prompt
from ragapp.modules.retrieval.base import ScoredPassage

_ABSTENTION_MESSAGE = (
    "I don't have strong enough supporting evidence in the corpus to answer this "
    "confidently, so I'm abstaining rather than guessing."
)

_ABSTENTION_MESSAGE_VI = (
    "Hệ thống không tìm thấy tài liệu nội bộ có độ trùng khớp đủ tin cậy để trả lời câu hỏi này. "
    "Vui lòng kiểm tra lại mốc thời gian (ngày/tháng) hoặc từ khóa tra cứu."
)


def _get_abstention_message(query: str) -> str:
    vn_markers = ["ngày", "tháng", "năm", "tổng hợp", "công việc", "trạng thái", "tài liệu", "dự án", "bao nhiêu", "ai", "là gì", "thế nào", "ở đâu"]
    q_lower = query.lower()
    if any(m in q_lower for m in vn_markers) or any(ord(c) > 127 for c in query):
        return _ABSTENTION_MESSAGE_VI
    return _ABSTENTION_MESSAGE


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
            msg = _get_abstention_message(query)
            return GenerationResult(
                answer=msg,
                citations=[],
                abstained=True,
                confidence=decision.confidence,
            )

        prompt = build_prompt(query, passages)
        answer_text = normalize_answer_markers(await self._provider.complete(prompt), len(passages))
        citations = map_citations(answer_text, passages)
        return GenerationResult(
            answer=answer_text, citations=citations, abstained=False, confidence=decision.confidence
        )

    async def stream_generate(
        self, query: str, passages: list[ScoredPassage]
    ) -> AsyncIterator[tuple[str | None, GenerationResult | None]]:
        """Streams response tokens and yields (token, None) then (None, final_result)."""
        decision = evaluate_guardrail(passages, self._tau)
        if decision.should_abstain:
            msg = _get_abstention_message(query)
            result = GenerationResult(
                answer=msg,
                citations=[],
                abstained=True,
                confidence=decision.confidence,
            )
            yield (msg, result)
            return

        prompt = build_prompt(query, passages)
        tokens: list[str] = []
        if hasattr(self._provider, "stream"):
            async for delta in self._provider.stream(prompt):
                tokens.append(delta)
                yield (delta, None)
        else:
            answer_text = await self._provider.complete(prompt)
            tokens.append(answer_text)
            yield (answer_text, None)

        full_answer = normalize_answer_markers("".join(tokens), len(passages))
        citations = map_citations(full_answer, passages)
        final_result = GenerationResult(
            answer=full_answer,
            citations=citations,
            abstained=False,
            confidence=decision.confidence,
        )
        yield (None, final_result)

