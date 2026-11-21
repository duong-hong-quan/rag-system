"""Export metrics-only copies of evaluation reports so every number in the thesis is versioned.

Raw reports in eval/reports/ stay git-ignored: some carry corpus excerpts (gold evidence
fragments, chunk text). This script keeps only run metadata, aggregate metrics, confidence
intervals, latencies and counts, which contain no corpus text.

  python eval/scripts/export_results.py eval/reports/phase3_2026-11-21 eval/results/phase3_2026-11-21
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

_METRIC_LOG_PREFIXES = ("{", "dev ", "TEST ", "rows=", "dev-best")


def _export_report(src: Path) -> dict | None:
    data = json.loads(src.read_text(encoding="utf-8"))
    if "results" in data and "meta" in data:  # run_experiments output
        meta = dict(data["meta"])
        meta["dataset"] = Path(str(meta.get("dataset", ""))).name
        return {"meta": meta, "results": data["results"]}
    if "results" in data and "model" in data:  # GPU/CPU re-rank script output
        return {k: v for k, v in data.items() if k != "queries"}
    if "rows" in data and "unresolved_evidence" in data:  # resolve_gold report
        return {
            "rows": data["rows"],
            "rows_unresolved": data.get("rows_unresolved"),
            "unresolved_evidence": len(data["unresolved_evidence"]),
            "ambiguous_sheet_matches": data.get("ambiguous_sheet_matches"),
            "unresolved_sources": sorted({e["source"] for e in data["unresolved_evidence"]}),
        }
    if "files" in data and "project" in data:  # ingest_corpus report
        return {"project": data["project"], "files": [{"file": f["file"], "access_tag": f["access_tag"]} for f in data["files"]]}
    return None


def main(src_dir: str, out_dir: str) -> int:
    src, out = Path(src_dir), Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    written, skipped = [], []
    for f in sorted(src.glob("*.json")):
        if f.name.startswith("INVALID_"):
            skipped.append(f"{f.name} (invalid run)")
            continue
        exported = _export_report(f)
        if exported is None:
            skipped.append(f"{f.name} (unknown format)")
            continue
        (out / f.name).write_text(json.dumps(exported, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        written.append(f.name)
    for log in sorted(src.glob("probe_*.log")):
        lines = [ln for ln in log.read_text(encoding="utf-8").splitlines() if ln.startswith(_METRIC_LOG_PREFIXES)]
        (out / log.name).write_text("\n".join(lines) + "\n", encoding="utf-8")
        written.append(log.name)
    scripts = src / "scripts"
    if scripts.is_dir():
        shutil.copytree(scripts, out / "scripts", dirs_exist_ok=True)
        written.append("scripts/")
    print(f"exported {len(written)} items to {out}")
    for s in skipped:
        print("skipped", s)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(*sys.argv[1:3]))
