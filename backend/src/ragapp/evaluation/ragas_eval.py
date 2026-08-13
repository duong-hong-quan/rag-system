"""RAGAS integration (proposal §evalmethod, O3/RQ2: faithfulness >= 0.90,
answer relevancy >= 0.85, context precision >= 0.80). Usable against
mock-generator output early (see generation/llm_providers/stub_provider.py)
and real pipeline output once available — same call shape either way.

Requires the `eval` extra: `pip install -e ".[eval]"`.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class RagasSample:
    question: str
    answer: str
    contexts: list[str]
    ground_truth: str | None = None


@dataclass(frozen=True)
class RagasResult:
    faithfulness: float
    answer_relevancy: float
    context_precision: float


def run_ragas(samples: list[RagasSample]) -> RagasResult:
    """Thin wrapper so callers don't import `ragas` directly (keeps it an
    optional dependency for anything that doesn't run the eval harness)."""
    from datasets import Dataset
    from ragas import evaluate
    from ragas.metrics import answer_relevancy, context_precision, faithfulness

    dataset = Dataset.from_list(
        [
            {
                "question": s.question,
                "answer": s.answer,
                "contexts": s.contexts,
                "ground_truth": s.ground_truth or "",
            }
            for s in samples
        ]
    )
    scores = evaluate(dataset, metrics=[faithfulness, answer_relevancy, context_precision])
    return RagasResult(
        faithfulness=scores["faithfulness"],
        answer_relevancy=scores["answer_relevancy"],
        context_precision=scores["context_precision"],
    )
