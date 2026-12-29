"""Aggregate answer_ablation.py output into one metrics-only file.

Reads answers_*.jsonl, faith_key.json, faith/grades*.jsonl, blind_key.json and blind_grades*.jsonl
({"id", "grade": correct|partial|incorrect|declined}) from --dir, checks that nothing is
missing, and writes scores with paired bootstrap differences from the full pipeline.
Run from backend/ with PYTHONPATH=src.
"""

import argparse
import json
from pathlib import Path

from ragapp.evaluation.stats import bootstrap_ci, paired_bootstrap, percentile

REFERENCE = "full_k15"


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]


def context_precision(useful: set[int], k: int) -> float:
    """Mean precision at the ranks of useful passages (0 when none is useful)."""
    hits, precisions = 0, []
    for rank in range(1, k + 1):
        if rank in useful:
            hits += 1
            precisions.append(hits / rank)
    return sum(precisions) / len(precisions) if precisions else 0.0


def versus(values: dict[int, float], base: dict[int, float]) -> dict:
    assert values.keys() == base.keys()
    rows = sorted(values)
    d = paired_bootstrap([values[r] for r in rows], [base[r] for r in rows])
    return {"diff": round(d.mean_diff, 3), "ci": [round(d.ci.low, 3), round(d.ci.high, 3)], "p": round(d.p_value, 3)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    rows = {r["row"]: r for r in json.loads((args.dir / "passages.json").read_text(encoding="utf-8"))["rows"]}
    arms_of = {n: r["arms"] for n, r in rows.items()}
    for g in json.loads((args.dir / "gpu.json").read_text(encoding="utf-8"))["rows"]:
        arms_of[g["row"]]["no_rewrite"] = g["no_rewrite"]
    answerable = {n for n, r in rows.items() if r["answerable"]}
    key = json.loads((args.dir / "blind_key.json").read_text())
    grades = {g["id"]: g["grade"] for p in sorted(args.dir.glob("blind_grades*.jsonl")) for g in read_jsonl(p)}
    assert grades.keys() == key.keys(), f"missing {len(key.keys() - grades.keys())}, unknown {len(grades.keys() - key.keys())}"
    assert set(grades.values()) <= {"correct", "partial", "incorrect", "declined"}

    grade: dict[str, dict[int, str]] = {}
    for i, k in key.items():
        grade.setdefault(k["arm"], {})[k["row"]] = grades[i]
    faith: dict[str, dict[int, float]] = {}
    useful: dict[str, dict[int, set[int]]] = {}
    fkey = json.loads((args.dir / "faith_key.json").read_text(encoding="utf-8"))
    judged = [j for p in sorted((args.dir / "faith").glob("grades*.jsonl")) for j in read_jsonl(p)]
    by_id = {j["id"]: j for j in judged if "id" in j}
    by_q = {int(j["q"][1:]): set(j["useful"]) for j in judged if "q" in j}
    assert by_id.keys() == fkey["answers"].keys() and {str(q) for q in by_q} == fkey["passages"].keys()
    assert len(judged) == len(by_id) + len(by_q)
    claims: dict[str, list[int]] = {}
    for i, k in fkey["answers"].items():
        j = by_id[i]
        assert 0 <= j["supported"] <= j["claims"]
        claims.setdefault(k["arm"], [0, 0])
        claims[k["arm"]][0] += j["supported"]
        claims[k["arm"]][1] += j["claims"]
        if j["claims"]:  # an answer without factual claims has no faithfulness
            faith.setdefault(k["arm"], {})[k["row"]] = j["supported"] / j["claims"]
        useful_ids = {fkey["passages"][str(k["row"])][n - 1] for n in by_q[k["row"]]}
        given = arms_of[k["row"]][k["arm"]]
        useful.setdefault(k["arm"], {})[k["row"]] = {n for n, p in enumerate(given, start=1) if p["id"] in useful_ids}

    correct = {a: {n: float(g[n] == "correct") for n in answerable} for a, g in grade.items()}
    precision = {a: {n: context_precision(u, len(arms_of[n][a])) for n, u in t.items()} for a, t in useful.items()}

    report: dict = {"reference_arm": REFERENCE, "n_answerable": len(answerable), "arms": {}}
    for arm, g in sorted(grade.items()):
        ans = [g[n] for n in answerable]
        gen = [a["generation_s"] for a in read_jsonl(args.dir / f"answers_{arm}.jsonl") if a["row"] in answerable]
        entry: dict = {
            "grades": {x: ans.count(x) for x in ("correct", "partial", "incorrect", "declined")},
            "correct_rate": bootstrap_ci([correct[arm][n] for n in sorted(answerable)]).fmt(),
            "generation_s": {"p50": round(percentile(gen, 50), 2), "p95": round(percentile(gen, 95), 2)},
        }
        un = [g[n] for n in rows if n not in answerable and n in g]
        if un:
            entry["unanswerable"] = {x: un.count(x) for x in ("declined", "correct", "partial", "incorrect")}
        if arm != REFERENCE:
            entry["correct_vs_reference"] = versus(correct[arm], correct[REFERENCE])
        if arm in claims:
            entry["claims"] = {"supported": claims[arm][0], "total": claims[arm][1]}
            entry["useful_share"] = round(sum(len(u) / len(arms_of[n][arm]) for n, u in useful[arm].items()) / len(answerable), 3)
        for name, table in (("faithfulness", faith), ("context_precision", precision)):
            if arm in table:
                both = sorted(table[arm].keys() & table[REFERENCE].keys())
                entry[name] = {"n": len(table[arm]), "mean": round(sum(table[arm].values()) / len(table[arm]), 3)}
                if arm != REFERENCE:
                    entry[name]["vs_reference"] = {
                        "n": len(both), **versus({n: table[arm][n] for n in both}, {n: table[REFERENCE][n] for n in both})}
        report["arms"][arm] = entry
    args.out.write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
