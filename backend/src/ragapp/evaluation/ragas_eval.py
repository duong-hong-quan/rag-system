"""RAGAS integration (proposal §evalmethod, O3/RQ2: faithfulness >= 0.90,
answer relevancy >= 0.85, context precision >= 0.80). Usable against
mock-generator output early (see modules/generation/stub_provider.py)
and real pipeline output once available — same call shape either way.

Requires the `eval` extra: `pip install -e ".[eval]"` (ragas 0.4.x).

Judge: when `RAGAPP_GEMINI_API_KEY` is set, a Gemini chat model scores the answers
(`RAGAPP_RAGAS_JUDGE_MODEL`, default below; pick a model other than the generator) and the
configured local sentence encoder provides embeddings for answer relevancy. Without a key,
RAGAS falls back to its own default judge (OpenAI via `OPENAI_API_KEY`).
"""

import math
import os
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

DEFAULT_JUDGE_MODEL = "gemini-3.5-flash"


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
    judge_model: str = "ragas-default"


class JudgeQuotaExhausted(RuntimeError):
    """The judge provider refused further requests (HTTP 429 / RESOURCE_EXHAUSTED)."""


def judge_model_name() -> str:
    from ragapp.core.config import get_settings

    if not get_settings().gemini_api_key:
        return "ragas-default"
    return os.environ.get("RAGAPP_RAGAS_JUDGE_MODEL", DEFAULT_JUDGE_MODEL)


@lru_cache(maxsize=1)
def _gemini_judge() -> tuple[Any, Any] | None:
    """(llm, embeddings) for a Gemini judge, or None when no key is configured."""
    from ragapp.core.config import get_settings

    settings = get_settings()
    if not settings.gemini_api_key:
        return None
    from langchain_google_genai import ChatGoogleGenerativeAI
    from langchain_huggingface import HuggingFaceEmbeddings
    from ragas.embeddings import LangchainEmbeddingsWrapper
    from ragas.llms import LangchainLLMWrapper

    # bypass_n: Gemini models reject multi-candidate requests (answer relevancy asks for n=3),
    # so ragas issues n separate calls instead.
    llm = LangchainLLMWrapper(
        ChatGoogleGenerativeAI(
            model=judge_model_name(), google_api_key=settings.gemini_api_key, temperature=0
        ),
        bypass_n=True,
    )
    embeddings = LangchainEmbeddingsWrapper(
        HuggingFaceEmbeddings(model_name=settings.embedding_model_name)
    )
    return llm, embeddings


def _evaluate(samples: list[RagasSample], metrics: list[Any], raise_exceptions: bool) -> Any:
    from ragas import EvaluationDataset, RunConfig, SingleTurnSample, evaluate

    dataset = EvaluationDataset(
        samples=[
            SingleTurnSample(
                user_input=s.question,
                response=s.answer,
                retrieved_contexts=s.contexts,
                reference=s.ground_truth or "",
            )
            for s in samples
        ]
    )
    kwargs: dict[str, Any] = {}
    judge = _gemini_judge()
    if judge is not None:
        kwargs["llm"], kwargs["embeddings"] = judge
    run_config = RunConfig(
        timeout=int(os.environ.get("RAGAPP_RAGAS_TIMEOUT_S", "900")),
        max_workers=int(os.environ.get("RAGAPP_RAGAS_WORKERS", "2")),
        max_retries=int(os.environ.get("RAGAPP_RAGAS_RETRIES", "3")),
    )
    return evaluate(
        dataset,
        metrics=metrics,
        run_config=run_config,
        raise_exceptions=raise_exceptions,
        show_progress=False,
        **kwargs,
    )


def _is_quota_error(exc: BaseException) -> bool:
    text = f"{type(exc).__name__} {exc}"
    return "RESOURCE_EXHAUSTED" in text or "429" in text or "RateLimit" in text


ALL_METRICS = ("faithfulness", "answer_relevancy", "context_precision")


def score_sample(
    sample: RagasSample,
    context_precision_k: int | None = None,
    metrics: tuple[str, ...] = ALL_METRICS,
) -> dict[str, float]:
    """Scores one sample on `metrics`. Faithfulness and answer relevancy use every context the
    generator saw; context precision uses the first `context_precision_k` (all when None).
    Raises JudgeQuotaExhausted when the judge is rate-limited, so callers can resume later."""
    from ragas.metrics import answer_relevancy, context_precision, faithfulness

    by_name = {"faithfulness": faithfulness, "answer_relevancy": answer_relevancy}
    main_metrics = [by_name[m] for m in metrics if m in by_name]
    cp_contexts = sample.contexts[:context_precision_k] if context_precision_k else sample.contexts
    cp_sample = RagasSample(sample.question, sample.answer, cp_contexts, sample.ground_truth)
    scores: dict[str, float] = {}
    try:
        if main_metrics:
            main = _evaluate([sample], main_metrics, raise_exceptions=True)
            row = main.to_pandas().iloc[0]
            for m in metrics:
                if m in by_name:
                    scores[m] = float(row[m])
        if "context_precision" in metrics:
            cp = _evaluate([cp_sample], [context_precision], raise_exceptions=True)
            scores["context_precision"] = float(cp.to_pandas().iloc[0]["context_precision"])
    except Exception as exc:
        if _is_quota_error(exc):
            raise JudgeQuotaExhausted(str(exc)[:300]) from exc
        raise
    return scores


def run_ragas(samples: list[RagasSample]) -> RagasResult:
    """Batch scoring (means over samples, NaN-safe). Prefer `ragas_run` with a cache for
    rate-limited judges."""
    rows = [score_sample(s) for s in samples]

    def mean(key: str) -> float:
        vals = [r[key] for r in rows if key in r and not math.isnan(r[key])]
        return sum(vals) / len(vals) if vals else math.nan

    return RagasResult(
        faithfulness=mean("faithfulness"),
        answer_relevancy=mean("answer_relevancy"),
        context_precision=mean("context_precision"),
        judge_model=judge_model_name(),
    )
