"""Abstention (guardrail) calibration. Sweeps tau over labelled examples and
reports abstention precision/recall so `guardrail_tau` is chosen from data
instead of a placeholder (audit finding; proposal §components)."""

from dataclasses import dataclass


@dataclass(frozen=True)
class AbstentionExample:
    confidence: float  # normalised guardrail confidence in [0, 1]
    answerable: bool  # gold label: the corpus contains the answer


@dataclass(frozen=True)
class AbstentionPoint:
    tau: float
    precision: float  # of abstentions, share that were truly unanswerable
    recall: float  # of unanswerable queries, share that were abstained
    answered_recall: float  # of answerable queries, share still answered
    f1: float


def evaluate_tau(examples: list[AbstentionExample], tau: float) -> AbstentionPoint:
    abstain = [e.confidence < tau for e in examples]
    tp = sum(1 for e, a in zip(examples, abstain, strict=True) if a and not e.answerable)
    fp = sum(1 for e, a in zip(examples, abstain, strict=True) if a and e.answerable)
    fn = sum(1 for e, a in zip(examples, abstain, strict=True) if not a and not e.answerable)
    answerable_total = sum(1 for e in examples if e.answerable)
    answered_ok = sum(1 for e, a in zip(examples, abstain, strict=True) if not a and e.answerable)
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0.0
    answered_recall = answered_ok / answerable_total if answerable_total else 0.0
    return AbstentionPoint(tau, precision, recall, answered_recall, f1)


def sweep_tau(
    examples: list[AbstentionExample], taus: list[float] | None = None
) -> list[AbstentionPoint]:
    grid = taus if taus is not None else [i / 100 for i in range(0, 101, 2)]
    return [evaluate_tau(examples, t) for t in grid]


def best_tau(points: list[AbstentionPoint], min_answered_recall: float = 0.9) -> AbstentionPoint:
    """Highest-F1 tau that keeps at least `min_answered_recall` of answerable
    queries answered (avoids a guardrail that refuses everything)."""
    feasible = [p for p in points if p.answered_recall >= min_answered_recall] or points
    return max(feasible, key=lambda p: p.f1)


def main() -> None:
    """Sweeps tau over an answers JSONL written by `run_experiments --answers-out`.

    NOTE: `guardrail_tau >= 0.05` is compared on the normalised [0, 1] confidence scale
    (what this tool sweeps). Values below 0.05 are compared on the raw RRF scale, so pick
    a normalised tau >= 0.05 when copying the result into settings."""
    import argparse
    import json
    from pathlib import Path

    ap = argparse.ArgumentParser(description=main.__doc__)
    ap.add_argument("--answers", type=Path, required=True)
    ap.add_argument("--ablation", default="full_pipeline")
    ap.add_argument("--min-answered-recall", type=float, default=0.9)
    args = ap.parse_args()
    rows = [json.loads(line) for line in args.answers.read_text(encoding="utf-8").splitlines() if line.strip()]
    ex = [
        AbstentionExample(float(r["confidence"]), bool(r.get("answerable", True)))
        for r in rows
        if r["ablation"] == args.ablation
    ]
    if not ex or all(e.answerable for e in ex):
        raise SystemExit("Need rows with answerable=false to calibrate abstention.")
    pts = sweep_tau(ex)
    best = best_tau(pts, args.min_answered_recall)
    print(json.dumps({"n": len(ex), "best": best.__dict__, "curve": [p.__dict__ for p in pts]}, indent=2))


if __name__ == "__main__":
    main()
