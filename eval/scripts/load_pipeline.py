"""Concurrent load test of the query pipeline (in process, no HTTP layer).

N workers send questions concurrently for a fixed duration; each worker has its own DB
session and builds the production pipeline (`build_query_pipeline`) from the current
settings. Use a stub LLM (RAGAPP_LLM_PROVIDER=stub) to measure retrieval and re-ranking
under load without spending provider quota; add the separately measured generation latency
to obtain an end-to-end estimate. With a real provider the same script measures end-to-end latency
(a declined question makes no LLM call and is counted). The query cache is bypassed by making every question unique.

Run inside the backend container:
    RAGAPP_LLM_PROVIDER=stub python eval/scripts/load_pipeline.py \
        --dataset /tmp/eval/datasets/test.jsonl --workers 1 5 10 --duration 120 \
        --out /tmp/eval/reports/load_pipeline.json
"""

import argparse
import asyncio
import itertools
import json
import time
from collections.abc import Iterator
from pathlib import Path

import ragapp.evaluation  # noqa: F401  (registers ORM mappers)
from ragapp.core.config import get_settings
from ragapp.core.db import session_scope
from ragapp.evaluation.stats import percentile
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.orchestration.factory import build_query_pipeline


async def _worker(questions, stop_at: float, access: AccessFilter, latencies: list[float], errors: list[str]) -> None:
    async with session_scope() as session:
        pipe = build_query_pipeline(session)
        while time.perf_counter() < stop_at:
            q = next(questions)
            t0 = time.perf_counter()
            try:
                result = await pipe.run(q, access)
                if result.cache_hit:
                    raise RuntimeError("cache hit: the question was not unique")
                # Providers return an error message as text instead of raising: count it as an error.
                provider_error = getattr(pipe._generation._provider, "last_error", None)
                if provider_error and not result.abstained:
                    errors.append(provider_error[:200])
                    if "spending cap" in provider_error or "credits are depleted" in provider_error:
                        return  # no further call can succeed
                    continue
                latencies.append((time.perf_counter() - t0) * 1000)
            except Exception as exc:  # noqa: BLE001  (a load test records failures, not raises)
                errors.append(f"{type(exc).__name__}: {exc}"[:200])


async def run_level(n_workers: int, duration_s: float, questions: Iterator[str], access: AccessFilter) -> dict:
    latencies: list[float] = []
    errors: list[str] = []
    t0 = time.perf_counter()
    stop_at = t0 + duration_s
    await asyncio.gather(*(_worker(questions, stop_at, access, latencies, errors) for _ in range(n_workers)))
    wall = time.perf_counter() - t0
    return {
        "workers": n_workers,
        "requests": len(latencies),
        "errors": len(errors),
        "error_examples": errors[:3],
        "wall_s": round(wall, 1),
        "throughput_rps": round(len(latencies) / wall, 3) if wall else 0.0,
        "latency_ms": {
            "p50": round(percentile(latencies, 50)) if latencies else None,
            "p95": round(percentile(latencies, 95)) if latencies else None,
            "max": round(max(latencies)) if latencies else None,
        },
    }


async def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dataset", type=Path, required=True)
    ap.add_argument("--workers", type=int, nargs="+", default=[1, 5, 10])
    ap.add_argument("--duration", type=float, default=120.0)
    ap.add_argument("--out", type=Path, default=None)
    args = ap.parse_args()
    base = [json.loads(line)["query"] for line in args.dataset.read_text(encoding="utf-8").splitlines() if line.strip()]
    access = AccessFilter.from_tags(["public", "internal", "confidential"])
    s = get_settings()
    report = {
        "config": {"llm_provider": s.llm_provider, "reranker": s.reranker, "cross_encoder_model": s.cross_encoder_model,
                   "rerank_candidates": s.rerank_candidates, "rrf_k": s.rrf_k, "dense_weight": s.hybrid_dense_weight,
                   "duration_s": args.duration, "dataset": args.dataset.name, "cache": "bypassed (unique questions)"},
        "levels": [],
    }
    # Unique text per request so the query/result caches never serve a hit. One stream for all levels:
    # restarting the counter at each level would repeat the previous level's questions and hit the cache.
    questions = (f"{q} #{i}" for i, q in enumerate(itertools.cycle(base)))
    for n in args.workers:
        level = await run_level(n, args.duration, questions, access)
        report["levels"].append(level)
        print(json.dumps(level), flush=True)
    if args.out:
        args.out.write_text(json.dumps(report, indent=1), encoding="utf-8")


if __name__ == "__main__":
    asyncio.run(main())
