"""Scores an answers JSONL (from `run_experiments --answers-out`) with RAGAS per
ablation arm. Unanswerable, abstained or empty-context rows are excluded from RAGAS and
reported separately, so abstention is measured by `abstention.py` instead.

Scoring is per sample and resumable: every scored sample is appended to `--cache`, and a
rate-limited judge (HTTP 429) stops the run cleanly; re-running continues where it stopped.

Requires the `eval` extra and an LLM judge (see `ragas_eval`). Use a judge different from
the generator model where possible.

Usage:
    python -m ragapp.evaluation.ragas_run --answers ../eval/reports/answers.jsonl \\
        --cache ../eval/reports/ragas_cache.jsonl --out ../eval/reports/ragas.json \\
        [--ablations full_pipeline] [--context-precision-k 5]
"""

import argparse
import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

from ragapp.evaluation.ragas_eval import (
    ALL_METRICS,
    JudgeQuotaExhausted,
    RagasSample,
    judge_model_name,
    score_sample,
)
from ragapp.evaluation.stats import bootstrap_ci

METRICS = ALL_METRICS


def _load_cache(path: Path | None) -> dict[tuple[str, str], dict[str, Any]]:
    if path is None or not path.exists():
        return {}
    cache = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            r = json.loads(line)
            cache[(r["ablation"], r["query"])] = r
    return cache


def summarise(
    scored: list[dict[str, Any]], excluded: dict[str, dict[str, int]], pending: dict[str, int]
) -> dict[str, Any]:
    by_arm: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in scored:
        by_arm[r["ablation"]].append(r)
    report: dict[str, Any] = {}
    for arm in sorted(set(by_arm) | set(excluded) | set(pending)):
        rows = by_arm.get(arm, [])
        entry: dict[str, Any] = {
            "n_scored": len(rows),
            "n_pending": pending.get(arm, 0),
            **{f"excluded_{k}": v for k, v in excluded.get(arm, {}).items()},
            "judge_model": rows[0]["judge_model"] if rows else judge_model_name(),
        }
        for m in METRICS:
            vals = [float(r[m]) for r in rows if r.get(m) is not None and not math.isnan(float(r[m]))]
            entry[m] = bootstrap_ci(vals).fmt() if vals else None
            entry[f"{m}_n"] = len(vals)
        report[arm] = entry
    return report


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--answers", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--cache", type=Path, default=None, help="per-sample results (JSONL), enables resume")
    ap.add_argument("--ablations", nargs="*", default=None, help="arms to score (default: all)")
    ap.add_argument("--context-precision-k", type=int, default=None)
    ap.add_argument("--limit", type=int, default=None, help="score at most N new samples this run")
    ap.add_argument("--metrics", nargs="*", default=list(ALL_METRICS), choices=list(ALL_METRICS))
    args = ap.parse_args()

    cache = _load_cache(args.cache)
    excluded: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    todo: list[tuple[str, RagasSample]] = []
    for line in args.answers.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        r = json.loads(line)
        arm = r["ablation"]
        if args.ablations and arm not in args.ablations:
            continue
        if r.get("answerable", True) is False:
            excluded[arm]["unanswerable"] += 1
            continue
        if r["abstained"] or not r.get("contexts"):
            excluded[arm]["abstained_or_no_context"] += 1
            continue
        if (arm, r["query"]) not in cache:
            todo.append((arm, RagasSample(r["query"], r["answer"], r["contexts"], r.get("ground_truth"))))

    new = 0
    stopped = None
    with (args.cache.open("a", encoding="utf-8") if args.cache else open(1, "w", closefd=False)) as sink:
        for arm, sample in todo:
            if args.limit is not None and new >= args.limit:
                break
            try:
                scores = score_sample(sample, args.context_precision_k, tuple(args.metrics))
            except JudgeQuotaExhausted as exc:
                stopped = str(exc)
                break
            row = {"ablation": arm, "query": sample.question, "judge_model": judge_model_name(),
                   "context_precision_k": args.context_precision_k, "metrics": args.metrics, **scores}
            cache[(arm, sample.question)] = row
            if args.cache:
                sink.write(json.dumps(row, ensure_ascii=False) + "\n")
                sink.flush()
            new += 1
            print(f"scored {new}/{len(todo)} {arm}: " + ", ".join(f"{k}={v:.3f}" for k, v in scores.items()),
                  file=sys.stderr, flush=True)

    scored_keys = {(arm, s.question) for arm, s in todo}
    pending: dict[str, int] = defaultdict(int)
    for arm, s in todo:
        if (arm, s.question) not in cache:
            pending[arm] += 1
    rows = [r for k, r in cache.items() if not args.ablations or k[0] in args.ablations]
    report = summarise(rows, excluded, pending)
    report["_run"] = {"new_scored": new, "remaining": sum(pending.values()), "stopped_on_quota": stopped,
                      "context_precision_k": args.context_precision_k, "queued_this_run": len(scored_keys)}
    text = json.dumps(report, indent=2, ensure_ascii=False)
    print(text)
    if args.out:
        args.out.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
