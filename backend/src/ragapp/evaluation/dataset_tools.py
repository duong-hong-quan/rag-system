"""Phase 3 dataset tooling (pure Python, no DB): validate, split, anonymise, attach-meta.

Row schema (one JSON object per line):
  query: str                      required
  qtype: lookup|aggregate|date|multiturn|unanswerable|injection   required
  answerable: bool                required (False <=> no gold passages)
  relevant_passage_ids: [str]     required, empty iff not answerable
  ground_truth: str|null          reference answer (needed for RAGAS on answerable rows)
  access_tag: public|internal|confidential   default public
  history: [{"role","content"}]   required for multiturn
  source: synthetic|log|handwritten
  split: dev|test                 written by `split`

Usage (from backend/):
  python -m ragapp.evaluation.dataset_tools validate --dataset ../eval/datasets/queries_full.jsonl
  python -m ragapp.evaluation.dataset_tools attach-meta --final queries_final.jsonl \
      --seed queries_seed.jsonl --out ../eval/datasets/queries_full.jsonl
  python -m ragapp.evaluation.dataset_tools split --dataset ../eval/datasets/queries_full.jsonl \
      --dev-out ../eval/datasets/dev.jsonl --test-out ../eval/datasets/test.jsonl --seed 42
  python -m ragapp.evaluation.dataset_tools anonymize --in raw.jsonl --out clean.jsonl \
      --map-out ../../private/anon_map.json [--blocklist names.txt]
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sys
from collections import Counter, defaultdict
from collections.abc import Callable
from pathlib import Path
from typing import Any

QTYPES = ("lookup", "aggregate", "date", "multiturn", "unanswerable", "injection")
TAGS = ("public", "internal", "confidential")
SOURCES = ("synthetic", "log", "handwritten")

MIN_N = 150
MIN_UNANSWERABLE = 0.20
MIN_MULTITURN = 0.15


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows = []
    with path.open(encoding="utf-8") as f:
        for i, line in enumerate(f, 1):
            line = line.strip()
            if line:
                try:
                    rows.append(json.loads(line))
                except json.JSONDecodeError as e:
                    raise ValueError(f"{path}:{i}: invalid JSON ({e})") from e
    return rows


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def norm_query(q: str) -> str:
    return re.sub(r"\s+", " ", q.strip().lower())


def validate_rows(
    rows: list[dict[str, Any]],
    min_n: int = MIN_N,
    require_resolved: bool = False,
    min_unanswerable: float = MIN_UNANSWERABLE,
    min_multiturn: float = MIN_MULTITURN,
) -> tuple[list[str], list[str], dict[str, Any]]:
    """Return (errors, warnings, composition). Errors make a dataset unusable."""
    errors: list[str] = []
    warnings: list[str] = []
    seen: dict[str, int] = {}
    for i, r in enumerate(rows, 1):
        tag = f"row {i}"
        q = r.get("query")
        if not isinstance(q, str) or not q.strip():
            errors.append(f"{tag}: missing/empty query")
            continue
        key = norm_query(q) + "|" + json.dumps(r.get("history") or [], sort_keys=True)
        if key in seen:
            errors.append(f"{tag}: duplicate of row {seen[key]}")
        seen[key] = i
        qt = r.get("qtype")
        if qt not in QTYPES:
            errors.append(f"{tag}: qtype {qt!r} not in {QTYPES}")
        ans = r.get("answerable")
        if not isinstance(ans, bool):
            errors.append(f"{tag}: answerable must be bool")
        gold = r.get("relevant_passage_ids")
        if not isinstance(gold, list):
            errors.append(f"{tag}: relevant_passage_ids must be a list")
        elif isinstance(ans, bool):
            if ans and not gold:
                if r.get("gold_evidence") and not require_resolved:
                    warnings.append(f"{tag}: gold ids unresolved (run resolve_gold after ingestion)")
                else:
                    errors.append(f"{tag}: answerable but no relevant_passage_ids")
            if not ans and gold:
                errors.append(f"{tag}: unanswerable but has relevant_passage_ids")
        if qt == "unanswerable" and ans is True:
            errors.append(f"{tag}: qtype unanswerable but answerable=true")
        if qt == "multiturn" and not r.get("history"):
            errors.append(f"{tag}: multiturn needs non-empty history")
        if r.get("access_tag", "public") not in TAGS:
            errors.append(f"{tag}: access_tag {r.get('access_tag')!r} not in {TAGS}")
        if r.get("source") is not None and r["source"] not in SOURCES:
            errors.append(f"{tag}: source {r['source']!r} not in {SOURCES}")
        if ans is True and not r.get("ground_truth"):
            warnings.append(f"{tag}: no ground_truth (RAGAS reference-based metrics unavailable)")

    n = len(rows)
    by_type = Counter(r.get("qtype") for r in rows)
    by_source = Counter(r.get("source") or "unknown" for r in rows)
    n_un = sum(1 for r in rows if r.get("answerable") is False)
    n_mt = by_type.get("multiturn", 0)
    comp = {
        "n": n,
        "by_qtype": dict(by_type),
        "by_source": dict(by_source),
        "unanswerable_frac": round(n_un / n, 3) if n else 0.0,
        "multiturn_frac": round(n_mt / n, 3) if n else 0.0,
    }
    if n < min_n:
        warnings.append(f"only {n} rows; protocol target >= {min_n}")
    if n and n_un / n < min_unanswerable:
        warnings.append(f"unanswerable {n_un / n:.0%} < {min_unanswerable:.0%}")
    if n and n_mt / n < min_multiturn:
        warnings.append(f"multiturn {n_mt / n:.0%} < {min_multiturn:.0%}")
    if n and by_source.get("synthetic", 0) == n:
        warnings.append("all rows synthetic; add log-sampled / handwritten rows")
    return errors, warnings, comp


def stratified_split(
    rows: list[dict[str, Any]], test_frac: float = 0.4, seed: int = 42
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Seeded split stratified by qtype. Rows sharing a normalised query stay together
    so no query leaks between dev and test."""
    if not 0 < test_frac < 1:
        raise ValueError("test_frac must be in (0,1)")
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rows:
        groups[norm_query(r["query"])].append(r)
    by_type: dict[str, list[str]] = defaultdict(list)
    for key, g in groups.items():
        by_type[str(g[0].get("qtype", "unknown"))].append(key)
    rng = random.Random(seed)
    dev: list[dict[str, Any]] = []
    test: list[dict[str, Any]] = []
    for qt in sorted(by_type):
        keys = sorted(by_type[qt])
        rng.shuffle(keys)
        n_test = round(len(keys) * test_frac)
        if len(keys) >= 2:
            n_test = min(max(n_test, 1), len(keys) - 1)
        for j, k in enumerate(keys):
            is_test = j < n_test
            for r in groups[k]:
                (test if is_test else dev).append({**r, "split": "test" if is_test else "dev"})
    return dev, test


_PATTERNS = (
    ("EMAIL", re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")),
    ("URL", re.compile(r"https?://\S+")),
    ("PHONE", re.compile(r"(?<!\d)(?:\+?84|0)[\s.-]?\d{2,3}[\s.-]?\d{3}[\s.-]?\d{3,4}(?!\d)")),
    ("IP", re.compile(r"\b\d{1,3}(?:\.\d{1,3}){3}\b")),
)


def _placeholder(kind: str, value: str, mapping: dict[str, str]) -> str:
    if value not in mapping:
        n = sum(1 for v in mapping.values() if v.startswith(f"[{kind}_")) + 1
        mapping[value] = f"[{kind}_{n}]"
    return mapping[value]


def anonymize_text(text: str, mapping: dict[str, str], blocklist: list[str]) -> str:
    """Replace emails/URLs/phones/IPs and blocklisted terms with stable placeholders.
    Personal names / project codenames cannot be detected reliably: list them in `blocklist`."""
    def _repl(kind: str) -> Callable[[re.Match[str]], str]:
        def _f(m: re.Match[str]) -> str:
            return _placeholder(kind, m.group(0), mapping)

        return _f

    for kind, pat in _PATTERNS:
        text = pat.sub(_repl(kind), text)

    def _term(m: re.Match[str]) -> str:
        return _placeholder("TERM", m.group(0).lower(), mapping)

    for term in sorted((t for t in blocklist if t), key=len, reverse=True):
        text = re.sub(re.escape(term), _term, text, flags=re.IGNORECASE)
    return text


def anonymize_rows(
    rows: list[dict[str, Any]], blocklist: list[str]
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    mapping: dict[str, str] = {}
    out = []
    for r in rows:
        r2 = dict(r)
        for f in ("query", "ground_truth"):
            if isinstance(r2.get(f), str):
                r2[f] = anonymize_text(r2[f], mapping, blocklist)
        if r2.get("history"):
            r2["history"] = [
                {**h, "content": anonymize_text(h.get("content", ""), mapping, blocklist)}
                for h in r2["history"]
            ]
        out.append(r2)
    return out, mapping


META_FIELDS = ("qtype", "answerable", "ground_truth", "history", "source")


def attach_meta(final: list[dict[str, Any]], seed: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """`build_dataset.py finalize` keeps only query/relevant_passage_ids/access_tag. Re-attach the
    seed's metadata by normalised query text; derive answerable from gold when seed lacks it."""
    seed_by_q = {norm_query(s["query"]): s for s in seed}
    out = []
    for r in final:
        s = seed_by_q.get(norm_query(r["query"]), {})
        r2 = dict(r)
        for k in META_FIELDS:
            if k in s and k not in r2:
                r2[k] = s[k]
        if "answerable" not in r2:
            r2["answerable"] = bool(r2.get("relevant_passage_ids"))
        if "qtype" not in r2:
            r2["qtype"] = "lookup" if r2["answerable"] else "unanswerable"
        out.append(r2)
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    v = sub.add_parser("validate")
    v.add_argument("--dataset", type=Path, required=True)
    v.add_argument("--min-n", type=int, default=MIN_N)
    v.add_argument("--strict", action="store_true", help="warnings also fail")
    v.add_argument("--require-resolved", action="store_true",
                   help="answerable rows must have relevant_passage_ids (use after resolve_gold)")
    s = sub.add_parser("split")
    s.add_argument("--dataset", type=Path, required=True)
    s.add_argument("--dev-out", type=Path, required=True)
    s.add_argument("--test-out", type=Path, required=True)
    s.add_argument("--test-frac", type=float, default=0.4)
    s.add_argument("--seed", type=int, default=42)
    a = sub.add_parser("anonymize")
    a.add_argument("--in", dest="inp", type=Path, required=True)
    a.add_argument("--out", type=Path, required=True)
    a.add_argument("--map-out", type=Path, required=True, help="keep OUTSIDE the repo")
    a.add_argument("--blocklist", type=Path, help="one sensitive term per line")
    m = sub.add_parser("attach-meta")
    m.add_argument("--final", type=Path, required=True)
    m.add_argument("--seed", type=Path, required=True)
    m.add_argument("--out", type=Path, required=True)
    args = ap.parse_args(argv)

    if args.cmd == "validate":
        errors, warnings, comp = validate_rows(
            load_jsonl(args.dataset), min_n=args.min_n, require_resolved=args.require_resolved
        )
        print(json.dumps(comp, ensure_ascii=False, indent=2))
        for w in warnings:
            print("WARN ", w)
        for e in errors:
            print("ERROR", e)
        return 1 if errors or (args.strict and warnings) else 0
    if args.cmd == "split":
        dev, test = stratified_split(load_jsonl(args.dataset), args.test_frac, args.seed)
        write_jsonl(args.dev_out, dev)
        write_jsonl(args.test_out, test)
        print(f"dev={len(dev)} test={len(test)} seed={args.seed}")
        return 0
    if args.cmd == "anonymize":
        bl = (
            [x.strip() for x in args.blocklist.read_text(encoding="utf-8").splitlines()]
            if args.blocklist
            else []
        )
        rows, mapping = anonymize_rows(load_jsonl(args.inp), bl)
        write_jsonl(args.out, rows)
        args.map_out.parent.mkdir(parents=True, exist_ok=True)
        args.map_out.write_text(json.dumps(mapping, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"anonymised {len(rows)} rows, {len(mapping)} replacements; map -> {args.map_out}")
        return 0
    rows = attach_meta(load_jsonl(args.final), load_jsonl(args.seed))
    write_jsonl(args.out, rows)
    print(f"wrote {len(rows)} rows to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
