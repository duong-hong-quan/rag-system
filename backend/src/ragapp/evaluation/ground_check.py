"""Grounding check for silver datasets: every gold_evidence fragment must occur verbatim
(whitespace-normalised) inside ONE cell/paragraph line of the named source in the corpus.
This guards against hallucinated ground truth; it does not replace human annotation.

  python -m ragapp.evaluation.ground_check index --corpus DIR --out index.json
  python -m ragapp.evaluation.ground_check verify --index index.json --dataset queries_silver.jsonl
Corpus keys: spec::<sheet> (xlsx sheets), perfxlsx::<sheet>, perfdoc, handoff, secevid (see FILE_KEYS).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

FILE_KEYS = {  # path suffix -> key prefix (single-doc files use the key as-is)
    "[OPEN EX MOS] Spec.xlsx": "spec",
    "BÁO CÁO TASK TỐI ƯU PERFORMANCE ORDER.xlsx": "perfxlsx",
    "Task tối ưu trang order.docx": "perfdoc",
    "Bản sao của Transfer MOS BE.docx": "handoff",
    "EVIDENCE SECURITY RISK OPEN-EX ECO SYSTEM.docx": "secevid",
}


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def _lines(value: object) -> list[str]:
    return [norm(x) for x in str(value).split("\n") if norm(x)]


def build_index(corpus: Path) -> dict[str, list[str]]:
    import docx
    import openpyxl

    idx: dict[str, list[str]] = {}
    for p in corpus.rglob("*"):
        key = FILE_KEYS.get(p.name)
        if not key:
            continue
        if p.suffix == ".xlsx":
            wb = openpyxl.load_workbook(p, data_only=True)
            for ws in wb.worksheets:
                out: list[str] = []
                for row in ws.iter_rows():
                    for c in row:
                        if c.value is not None:
                            out.extend(_lines(c.value))
                idx[f"{key}::{ws.title}"] = out
        else:
            d = docx.Document(p)
            out = []
            for para in d.paragraphs:
                out.extend(_lines(para.text))
            for t in d.tables:
                for r in t.rows:
                    for c in r.cells:
                        out.extend(_lines(c.text))
            idx[key] = out
    return idx


def verify(index: dict[str, list[str]], rows: list[dict]) -> list[str]:
    errs = []
    for i, r in enumerate(rows, 1):
        ev = r.get("gold_evidence") or []
        if r.get("answerable") and not ev:
            errs.append(f"row {i}: answerable without gold_evidence: {r['query'][:50]}")
        if not r.get("answerable") and ev:
            errs.append(f"row {i}: unanswerable but has gold_evidence")
        for e in ev:
            src, frag = e["source"], norm(e["text"])
            lines = index.get(src)
            if lines is None:
                errs.append(f"row {i}: unknown source {src!r}")
            elif not any(frag in ln for ln in lines):
                errs.append(f"row {i}: evidence not found in {src}: {frag[:70]!r}")
        if not r.get("answerable"):
            # unanswerable rows must not be answerable by a trivially matching phrase
            for tok in r.get("must_not_match", []):
                for src, lines in index.items():
                    if any(norm(tok).lower() in ln.lower() for ln in lines):
                        errs.append(f"row {i}: unanswerable but corpus contains {tok!r} in {src}")
    return errs


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("index")
    a.add_argument("--corpus", type=Path, required=True)
    a.add_argument("--out", type=Path, required=True)
    b = sub.add_parser("verify")
    b.add_argument("--index", type=Path, required=True)
    b.add_argument("--dataset", type=Path, required=True)
    args = ap.parse_args(argv)
    if args.cmd == "index":
        idx = build_index(args.corpus)
        args.out.write_text(json.dumps(idx, ensure_ascii=False), encoding="utf-8")
        print(f"indexed {len(idx)} sources, {sum(len(v) for v in idx.values())} lines")
        return 0
    idx = json.loads(args.index.read_text(encoding="utf-8"))
    rows = [json.loads(x) for x in args.dataset.read_text(encoding="utf-8").splitlines() if x.strip()]
    errs = verify(idx, rows)
    for e in errs:
        print("ERROR", e)
    print(f"{len(rows)} rows, {len(errs)} problems")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
