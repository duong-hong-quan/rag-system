"""Compare the filled review workbooks (one independent human annotator) with the LLM judgments.

    backend/.venv/bin/python eval/scripts/review_agreement.py \
        eval/reports/phase3_2026-11-21/human_review eval/results/phase3_2026-11-21/review_agreement.json

Reads 1_label_audit_77.xlsx and 2_answer_rating_19.xlsx (filled by the human annotator), the LLM audit
(eval/datasets/annotations/test_annotator1_claude-opus-5.5.jsonl) and the LLM judge results
(eval/results/phase3_2026-11-21/rq2_claude_judge.json). Writes metrics only (no text).
"""

import json
import sys
from pathlib import Path

from openpyxl import load_workbook

REPO = Path(__file__).resolve().parents[2]


def kappa(a: list[int], b: list[int]) -> float | None:
    n = len(a)
    if n == 0:
        return None
    po = sum(x == y for x, y in zip(a, b, strict=True)) / n
    pa, pb = sum(a) / n, sum(b) / n
    pe = pa * pb + (1 - pa) * (1 - pb)
    return None if pe == 1 else round((po - pe) / (1 - pe), 3)


def _int(v) -> int | None:
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def main(sheet_dir: str, out_path: str) -> None:
    d = Path(sheet_dir)
    audit = load_workbook(d / "1_label_audit_77.xlsx")["Audit"]
    author = {}
    for row in audit.iter_rows(min_row=2, values_only=True):
        author[int(row[0])] = {"L1": _int(row[7]), "L2": _int(row[8]), "U": _int(row[9])}
    llm = {}
    with open(REPO / "eval/datasets/annotations/test_annotator1_claude-opus-5.5.jsonl", encoding="utf-8") as fh:
        for line in fh:
            r = json.loads(line)
            llm[r["idx"]] = {"L1": r.get("L1_evidence_answers"), "L2": r.get("L2_reference_supported"),
                             "U": r.get("U_valid_unanswerable")}
    audit_report = {}
    for lab in ("L1", "L2", "U"):
        pairs = [(author[i][lab], llm[i][lab]) for i in author if author[i][lab] is not None and llm[i][lab] is not None]
        a, b = [p[0] for p in pairs], [p[1] for p in pairs]
        audit_report[lab] = {"n": len(pairs), "author_positive": sum(a), "llm_positive": sum(b),
                             "raw_agreement": round(sum(x == y for x, y in pairs) / len(pairs), 3) if pairs else None,
                             "cohen_kappa": kappa(a, b)}

    rating = load_workbook(d / "2_answer_rating_19.xlsx")["Chấm"]
    judge = json.loads((REPO / "eval/results/phase3_2026-11-21/rq2_claude_judge.json").read_text(encoding="utf-8"))
    llm_faithful = {r["row"]: int(r["faithfulness"] == 1.0) for r in judge["rows"] if not r["abstained"]}
    rows = []
    for row in rating.iter_rows(min_row=2, values_only=True):
        rows.append({"row": int(row[0]), "correct": _int(row[5]), "supported": _int(row[6]), "helpful": _int(row[7])})
    done = [r for r in rows if None not in (r["correct"], r["supported"], r["helpful"])]
    acceptable = [int(r["correct"] == 1 and r["supported"] == 1 and r["helpful"] >= 3) for r in done]
    pairs = [(r["correct"], llm_faithful[r["row"]]) for r in done if r["row"] in llm_faithful]
    answer_report = {
        "n_rated": len(done), "n_total": len(rows),
        "correct_rate": round(sum(r["correct"] for r in done) / len(done), 3) if done else None,
        "supported_rate": round(sum(r["supported"] for r in done) / len(done), 3) if done else None,
        "helpfulness_mean": round(sum(r["helpful"] for r in done) / len(done), 2) if done else None,
        "acceptable_rate": round(sum(acceptable) / len(done), 3) if done else None,
        "agreement_author_correct_vs_llm_fully_faithful": {
            "n": len(pairs), "raw_agreement": round(sum(x == y for x, y in pairs) / len(pairs), 3) if pairs else None,
            "cohen_kappa": kappa([p[0] for p in pairs], [p[1] for p in pairs])},
    }
    report = {"rater": "one independent human annotator", "label_audit": audit_report, "answer_rating": answer_report,
              "note": "kappa is uninformative when one rater gives nearly or exactly one value (U: 15/16 positive for "
                      "both; answer correctness: 19/19 for the human); read raw agreement there"}
    Path(out_path).write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
