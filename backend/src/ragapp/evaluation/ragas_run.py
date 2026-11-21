"""Scores an answers JSONL (from `run_experiments --answers-out`) with RAGAS per
ablation arm. Abstained or empty-context rows are excluded from RAGAS and
reported separately, so abstention is measured by `abstention.py` instead.

Requires the `eval` extra and an LLM judge configured the way your pinned
`ragas` version expects (e.g. OPENAI_API_KEY). Use a judge different from the
generator model where possible.

Usage:
    python -m ragapp.evaluation.ragas_run --answers ../eval/reports/answers.jsonl \\
        --out ../eval/reports/ragas.json
"""

import argparse
import json
from collections import defaultdict
from pathlib import Path

from ragapp.evaluation.ragas_eval import RagasSample, run_ragas


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--answers", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=None)
    args = ap.parse_args()

    groups: dict[str, list[RagasSample]] = defaultdict(list)
    skipped: dict[str, int] = defaultdict(int)
    for line in args.answers.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        r = json.loads(line)
        if r["abstained"] or not r.get("contexts"):
            skipped[r["ablation"]] += 1
            continue
        groups[r["ablation"]].append(
            RagasSample(r["query"], r["answer"], r["contexts"], r.get("ground_truth"))
        )

    report = {}
    for arm, samples in groups.items():
        res = run_ragas(samples)
        report[arm] = {
            "n": len(samples),
            "skipped_abstained_or_no_context": skipped.get(arm, 0),
            "faithfulness": res.faithfulness,
            "answer_relevancy": res.answer_relevancy,
            "context_precision": res.context_precision,
        }
    text = json.dumps(report, indent=2, ensure_ascii=False)
    print(text)
    if args.out:
        args.out.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
