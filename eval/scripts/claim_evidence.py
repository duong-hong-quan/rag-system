"""Judging aid for faithfulness: split each answer into claims and show, per claim, the best
matching context sentence plus which specific tokens (numbers, code, Japanese text, identifiers)
occur verbatim in the generator's contexts. The supported / unsupported verdict is made by the
judge; this script only retrieves evidence for it.

    python eval/scripts/claim_evidence.py answers.jsonl --rows 0-19 > claims.txt
"""

import argparse
import json
import re
import sys

_IMG = re.compile(r"!\[[^\]]*\]\([^)]*\)")
_CITE = re.compile(r"\[\d+(?:,\s*\d+)*\]")
_SPECIFIC = re.compile(r"`[^`]+`|\d[\d.,:/\-]*\d|\d|[぀-ヿ一-鿿]{2,}|[A-Za-z_][A-Za-z0-9_./-]{3,}")


def claims(answer: str) -> list[str]:
    text = _IMG.sub("", answer)
    out = []
    for line in text.splitlines():
        line = line.strip(" *#-\t")
        if not line or line.endswith(":") and len(line) < 80:
            continue
        for part in re.split(r"(?<=[.!?。])\s+", line):
            part = _CITE.sub("", part).strip()
            if len(part) > 12:
                out.append(part)
    return out


def best_line(claim: str, lines: list[str]) -> tuple[float, str]:
    words = set(re.findall(r"\w+", claim.lower()))
    best = (0.0, "")
    for ln in lines:
        lw = set(re.findall(r"\w+", ln.lower()))
        if lw:
            score = len(words & lw) / (len(words) or 1)
            if score > best[0]:
                best = (score, ln)
    return best


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("answers")
    ap.add_argument("--rows", default="0-19")
    args = ap.parse_args()
    lo, hi = (int(x) for x in args.rows.split("-"))
    with open(args.answers, encoding="utf-8") as fh:
        rows = [json.loads(line) for line in fh if line.strip()]
    for i in range(lo, min(hi + 1, len(rows))):
        r = rows[i]
        if r["abstained"]:
            print(f"### #{i} ABSTAINED\n")
            continue
        ctx = "\n".join(r["contexts"])
        ctx_lines = [ln.strip() for ln in re.split(r"\n|(?<=[.。])\s", ctx) if len(ln.strip()) > 5]
        print(f"### #{i} Q: {r['query']}")
        for j, c in enumerate(claims(r["answer"]), 1):
            toks = {t.strip("`") for t in _SPECIFIC.findall(c)}
            missing = sorted(t for t in toks if t and t not in ctx)
            score, ln = best_line(c, ctx_lines)
            print(f"  c{j}: {c[:220]}")
            print(f"      ctx({score:.2f}): {ln[:200]}")
            if missing:
                print(f"      NOT IN CONTEXT: {missing[:8]}")
        print()


if __name__ == "__main__":
    sys.exit(main())
