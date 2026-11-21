"""Blind human-evaluation tooling (proposal §evalmethod, O5/RQ2).

`make_blind_sheet` turns the answers JSONL written by
`ragapp.evaluation.run_experiments --answers-out` into
  * a reviewer sheet (CSV) with sample ids, query, answer and cited snippets only
    -- the pipeline arm is NOT included and rows are shuffled, and
  * a private key file mapping sample_id -> pipeline arm (never shown to reviewers).
`summarize_ratings` joins reviewer ratings back to the key and reports the
acceptance rate per arm plus Cohen's kappa for every reviewer pair.

Usage:
    python -m ragapp.evaluation.human_eval.sampler make \\
        --answers ../eval/reports/answers.jsonl --n 60 --seed 13 \\
        --sheet ../eval/reports/human_sheet.csv --key ../eval/reports/human_key.json
    python -m ragapp.evaluation.human_eval.sampler summarize \\
        --ratings ../eval/reports/ratings.csv --key ../eval/reports/human_key.json
Ratings CSV columns: sample_id,reviewer_id,correctness,citation_support,helpfulness
(correctness / citation_support as 1/0 or true/false; helpfulness 1-5).
"""

import argparse
import csv
import itertools
import json
import random
from collections import defaultdict
from pathlib import Path

from ragapp.evaluation.human_eval.kappa import cohens_kappa
from ragapp.evaluation.human_eval.rubric import RubricRating, acceptance_rate
from ragapp.evaluation.stats import bootstrap_ci


def make_blind_sheet(rows: list[dict], n_queries: int, seed: int) -> tuple[list[dict], dict[str, str]]:
    """Samples `n_queries` queries, keeps every arm's answer for each, shuffles."""
    by_query: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_query[r["query"]].append(r)
    rng = random.Random(seed)
    queries = sorted(by_query)
    rng.shuffle(queries)
    sheet: list[dict] = []
    key: dict[str, str] = {}
    counter = itertools.count(1)
    for q in queries[:n_queries]:
        for r in by_query[q]:
            sid = f"S{next(counter):04d}"
            key[sid] = r["ablation"]
            sheet.append(
                {
                    "sample_id": sid,
                    "query": q,
                    "answer": r["answer"],
                    "citation_snippets": " || ".join(r.get("contexts", [])),
                }
            )
    rng.shuffle(sheet)
    return sheet, key


def _truthy(v: str) -> bool:
    return str(v).strip().lower() in {"1", "true", "yes", "y"}


def load_ratings(path: Path) -> list[RubricRating]:
    out = []
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            h = int(row["helpfulness"])
            if not 1 <= h <= 5:
                raise ValueError(f"helpfulness must be 1-5, got {h} for {row['sample_id']}")
            out.append(
                RubricRating(
                    sample_id=row["sample_id"],
                    reviewer_id=row["reviewer_id"],
                    correctness=_truthy(row["correctness"]),
                    citation_support=_truthy(row["citation_support"]),
                    helpfulness=h,  # type: ignore[arg-type]
                )
            )
    return out


def summarize_ratings(ratings: list[RubricRating], key: dict[str, str]) -> dict:
    per_arm: dict[str, list[float]] = defaultdict(list)
    for r in ratings:
        per_arm[key[r.sample_id]].append(1.0 if r.is_acceptable_or_better else 0.0)
    arms = {
        arm: {"n": len(v), "acceptance": bootstrap_ci(v).fmt()} for arm, v in sorted(per_arm.items())
    }
    by_reviewer: dict[str, list[RubricRating]] = defaultdict(list)
    for r in ratings:
        by_reviewer[r.reviewer_id].append(r)
    kappas = {
        f"{a}~{b}": round(cohens_kappa(by_reviewer[a], by_reviewer[b]), 3)
        for a, b in itertools.combinations(sorted(by_reviewer), 2)
    }
    return {
        "reviewers": len(by_reviewer),
        "overall_acceptance": round(acceptance_rate(ratings), 4),
        "per_arm": arms,
        "pairwise_kappa": kappas,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    mk = sub.add_parser("make")
    mk.add_argument("--answers", type=Path, required=True)
    mk.add_argument("--n", type=int, default=60)
    mk.add_argument("--seed", type=int, default=13)
    mk.add_argument("--sheet", type=Path, required=True)
    mk.add_argument("--key", type=Path, required=True)
    sm = sub.add_parser("summarize")
    sm.add_argument("--ratings", type=Path, required=True)
    sm.add_argument("--key", type=Path, required=True)
    args = ap.parse_args()

    if args.cmd == "make":
        rows = [json.loads(line) for line in args.answers.read_text(encoding="utf-8").splitlines() if line.strip()]
        sheet, key = make_blind_sheet(rows, args.n, args.seed)
        with args.sheet.open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=["sample_id", "query", "answer", "citation_snippets"])
            w.writeheader()
            w.writerows(sheet)
        args.key.write_text(json.dumps(key, indent=2), encoding="utf-8")
        print(f"{len(sheet)} samples -> {args.sheet}; KEEP {args.key} AWAY from reviewers")
    else:
        key = json.loads(args.key.read_text(encoding="utf-8"))
        print(json.dumps(summarize_ratings(load_ratings(args.ratings), key), indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
