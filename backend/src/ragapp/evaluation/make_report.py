"""Turn eval/reports/*.json into one reviewable bundle: report.md + results_tables.tex + manifest.

Reads whatever exists (retrieval.json, ragas.json, abstention.json, resolve_report.json,
ingest.json, validate.txt) and NEVER invents numbers: missing inputs are listed as 'not run'.

  python -m ragapp.evaluation.make_report --reports ../eval/reports --out ../eval/reports/bundle
"""
from __future__ import annotations

import argparse
import hashlib
import json
import platform
import subprocess
from pathlib import Path
from typing import Any


def _load(p: Path) -> Any | None:
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None


def _git() -> str:
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    except Exception:
        return "unknown"


def _tex(s: str) -> str:
    return s.replace("\\", "\\textbackslash{}").replace("_", "\\_").replace("%", "\\%").replace("&", "\\&").replace("#", "\\#")


def retrieval_md(r: dict) -> tuple[str, str]:
    meta, res = r["meta"], r["results"]
    k = meta["k"]
    rk = f"recall@{k}"
    head = f"| Arm | Recall@{k} (95% CI) | MRR (95% CI) | p50 ms | p95 ms | Δ Recall vs bm25 (pp, CI, p) |\n|---|---|---|---|---|---|\n"
    tex = ["\\begin{tabular}{lccrrl}", "\\toprule",
           f"Arm & Recall@{k} (95\\% CI) & MRR (95\\% CI) & p50 ms & p95 ms & $\\Delta$ vs BM25 (pp) \\\\", "\\midrule"]
    rows = []
    for arm, e in res.items():
        d = e.get(f"recall@{k}_diff_vs_bm25")
        dtxt = "-" if not d else f"{d['mean_diff_pp']:+.2f} {d['ci']} p={d['p_value']}"
        rows.append(f"| {arm} | {e[rk]} | {e['mrr']} | {e['latency_ms_p50']} | {e['latency_ms_p95']} | {dtxt} |")
        tex.append(f"{_tex(arm)} & {_tex(str(e[rk]))} & {_tex(str(e['mrr']))} & {e['latency_ms_p50']} & {e['latency_ms_p95']} & {_tex(dtxt)} \\\\")
    tex += ["\\bottomrule", "\\end{tabular}"]
    return head + "\n".join(rows), "\n".join(tex)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--reports", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    R = a.reports
    parts = ["# Evaluation bundle\n", f"- git: `{_git()}`", f"- python: {platform.python_version()}",
             f"- platform: {platform.platform()}\n"]
    tex_parts: list[str] = []
    notrun: list[str] = []

    ing = _load(R / "ingest.json")
    parts.append("## Corpus ingested\n" + (", ".join(f"{f['file']} [{f['access_tag']}]" for f in ing["files"]) if ing else "not run") + "\n")
    res = _load(R / "resolve_report.json")
    if res:
        parts.append(f"## Gold resolution\nrows={res['rows']}, rows unresolved={res['rows_unresolved']}, "
                     f"unresolved evidence fragments={len(res['unresolved_evidence'])}, ambiguous={res['ambiguous_sheet_matches']}\n")
    else:
        notrun.append("resolve_report.json")

    ret = _load(R / "retrieval.json")
    if ret:
        md, tx = retrieval_md(ret)
        m = ret["meta"]
        parts.append(f"## Retrieval (dataset `{m['dataset']}`, n={m['n_queries']}, k={m['k']}, seed={m['seed']}, git {m['git']})\n\n{md}\n")
        tex_parts.append("% retrieval\n" + tx)
    else:
        notrun.append("retrieval.json")

    rg = _load(R / "ragas.json")
    if rg:
        lines = ["| Arm | n | skipped | Faithfulness | Answer relevancy | Context precision |", "|---|---|---|---|---|---|"]
        for arm, e in rg.items():
            lines.append(f"| {arm} | {e['n']} | {e['skipped_abstained_or_no_context']} | {e['faithfulness']} | {e['answer_relevancy']} | {e['context_precision']} |")
        parts.append("## RAGAS\n\n" + "\n".join(lines) + "\n")
    else:
        notrun.append("ragas.json (needs LLM judge key)")

    ab = _load(R / "abstention.json")
    if ab:
        parts.append("## Abstention sweep\n```json\n" + json.dumps(ab["best"], indent=2) + "\n```\n")
    else:
        notrun.append("abstention.json (needs answers)")

    inj = _load(R / "injection.json")
    if inj:
        parts.append("## Prompt injection\n```json\n" + json.dumps(inj, indent=2)[:2000] + "\n```\n")

    v = R / "dataset_validate.txt"
    if v.exists():
        parts.append("## Dataset validation\n```\n" + v.read_text(encoding="utf-8")[:2500] + "\n```\n")

    parts.append("## Not run / missing\n" + ("\n".join(f"- {x}" for x in notrun) if notrun else "- none"))
    (a.out / "report.md").write_text("\n".join(parts), encoding="utf-8")
    (a.out / "results_tables.tex").write_text("\n\n".join(tex_parts) or "% no tables\n", encoding="utf-8")
    files = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(R.glob("*")) if p.is_file()}
    (a.out / "manifest.json").write_text(json.dumps({"git": _git(), "files": files}, indent=2), encoding="utf-8")
    print(f"wrote bundle to {a.out}; not run: {notrun}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
