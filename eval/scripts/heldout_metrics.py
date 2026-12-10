"""Derive metrics-only abstention and latency tables from the held-out run.

The raw answers file of the held-out run (eval/reports/author_test/answers.jsonl) holds
generated answers and passage text, so it stays git-ignored. This script keeps only the
per-question confidence, the abstain decision and the stage timings, and writes:

  abstention_sweep.json  - guardrail decision re-applied for other thresholds (Table 5.x, tau)
  latency_profile.json   - per-stage P50/P95 latency of the sequential run

  python eval/scripts/heldout_metrics.py eval/reports/author_test/answers.jsonl \
      eval/results/author_test_2026-12-06
"""

from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path

TAUS = (0.505, 0.51, 0.515, 0.52, 0.53, 0.55, 0.60)
USED_TAU = 0.51


def _pct(values: list[float], q: float) -> float:
    """Percentile with linear interpolation (same as numpy's default)."""
    xs = sorted(values)
    pos = (len(xs) - 1) * q
    lo = int(pos)
    hi = min(lo + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo)


def _summary(ms: list[float]) -> dict:
    s = [v / 1000.0 for v in ms]
    return {"n": len(s), "p50_s": round(_pct(s, 0.5), 2), "p95_s": round(_pct(s, 0.95), 2)}


def abstention_sweep(rows: list[dict]) -> dict:
    unans = [r for r in rows if not r["answerable"]]
    ans = [r for r in rows if r["answerable"]]
    sweep = []
    for tau in TAUS:
        tp = sum(r["confidence"] < tau for r in unans)
        fp = sum(r["confidence"] < tau for r in ans)
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / len(unans)
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        sweep.append(
            {
                "tau": tau,
                "used": tau == USED_TAU,
                "unanswerable_declined": f"{tp}/{len(unans)}",
                "answerable_declined": f"{fp}/{len(ans)}",
                "precision": round(precision, 3),
                "recall": round(recall, 3),
                "f1": round(f1, 3),
            }
        )
    return {
        "n_answerable": len(ans),
        "n_unanswerable": len(unans),
        "decision": "decline when confidence < tau",
        "observed_at_run": {
            "unanswerable_declined": sum(r["abstained"] for r in unans),
            "answerable_declined": sum(r["abstained"] for r in ans),
        },
        "median_confidence": {
            "answerable": round(statistics.median(r["confidence"] for r in ans), 3),
            "unanswerable": round(statistics.median(r["confidence"] for r in unans), 3),
        },
        "confidence_range": [
            round(min(r["confidence"] for r in rows), 3),
            round(max(r["confidence"] for r in rows), 3),
        ],
        "sweep": sweep,
    }


def latency_profile(rows: list[dict]) -> dict:
    answered = [r for r in rows if not r["abstained"]]
    declined = [r for r in rows if r["abstained"]]

    def stage(name: str, subset: list[dict]) -> dict:
        return _summary([r["stage_timings_ms"][name] for r in subset if name in r["stage_timings_ms"]])

    def total(r: dict, skip: tuple[str, ...] = ()) -> float:
        return sum(v for k, v in r["stage_timings_ms"].items() if k not in skip)

    return {
        "unit": "seconds",
        "stages_answered": {
            name: stage(name, answered)
            for name in ("rewrite", "hybrid_retrieval", "rerank", "followup_retrieval", "generation")
        },
        "end_to_end_answered": _summary([total(r) for r in answered]),
        "end_to_end_declined": _summary([total(r) for r in declined]),
        "end_to_end_without_rerank_estimate": _summary(
            [total(r, skip=("rerank", "followup_retrieval")) for r in answered]
        ),
    }


def main() -> None:
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    rows = [json.loads(line) for line in src.read_text(encoding="utf-8").splitlines() if line.strip()]
    out.mkdir(parents=True, exist_ok=True)
    for name, data in (
        ("abstention_sweep.json", abstention_sweep(rows)),
        ("latency_profile.json", latency_profile(rows)),
    ):
        (out / name).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"wrote {out / name}")


if __name__ == "__main__":
    main()
