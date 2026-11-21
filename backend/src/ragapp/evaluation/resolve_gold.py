"""Resolve gold_evidence fragments to chunk ids after the corpus has been ingested.

Silver rows carry `gold_evidence: [{"source": "spec::SCREEN-007", "text": "<verbatim cell fragment>"}]`
(verified against the raw files by ground_check). Chunk ids only exist after ingestion, so this
step maps each fragment to the chunk(s) of the matching file whose text contains it, preferring
chunks whose metadata mentions the sheet name. Rows whose evidence cannot be resolved are
reported and left with empty relevant_passage_ids (never guessed).

  # from the database (needs the ingested corpus):
  python -m ragapp.evaluation.resolve_gold --dataset ../eval/datasets/queries_silver.jsonl \
      --out ../eval/datasets/queries_resolved.jsonl --from-db
  # or from an export: JSONL of {"id","filename","text","metadata"}
  python -m ragapp.evaluation.resolve_gold ... --chunks chunks_export.jsonl
"""
from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from pathlib import Path
from typing import Any

FILE_KEYS = {
    "[OPEN EX MOS] Spec.xlsx": "spec",
    "BÁO CÁO TASK TỐI ƯU PERFORMANCE ORDER.xlsx": "perfxlsx",
    "Task tối ưu trang order.docx": "perfdoc",
    "Bản sao của Transfer MOS BE.docx": "handoff",
    "EVIDENCE SECURITY RISK OPEN-EX ECO SYSTEM.docx": "secevid",
}


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def _squash(s: str) -> str:
    """Drop all whitespace: extractors split/merge spaces around CJK text and cell breaks."""
    return re.sub(r"\s+", "", s)


def resolve_rows(rows: list[dict[str, Any]], chunks: list[dict[str, Any]]):
    """Return (resolved_rows, report). chunk: {id, filename, text, metadata}."""
    by_key: dict[str, list[dict[str, Any]]] = {}
    for c in chunks:
        key = FILE_KEYS.get(Path(c.get("filename", "")).name)
        if key:
            by_key.setdefault(key, []).append({**c, "_n": _squash(c["text"]),
                                               "_meta": json.dumps(c.get("metadata") or {}, ensure_ascii=False)})
    out, unresolved, ambiguous = [], [], 0
    for r in rows:
        r2 = dict(r)
        ids: list[str] = []
        ok = True
        for e in r.get("gold_evidence") or []:
            key, _, sheet = e["source"].partition("::")
            frag = _norm(e["text"])
            hits = [c for c in by_key.get(key, []) if _squash(frag) in c["_n"]]
            pref = [c for c in hits if sheet and sheet in c["_meta"]]
            use = pref or hits
            if not use:
                ok = False
                unresolved.append({"query": r["query"], "source": e["source"], "text": frag[:80]})
                continue
            if not pref and len(hits) > 1 and sheet:
                ambiguous += 1
            ids.extend(str(c["id"]) for c in use)
        r2["relevant_passage_ids"] = sorted(set(ids)) if ok and ids else []
        if r.get("answerable") and not r2["relevant_passage_ids"]:
            r2["resolution"] = "unresolved"
        out.append(r2)
    report = {"rows": len(rows), "unresolved_evidence": unresolved, "ambiguous_sheet_matches": ambiguous,
              "rows_unresolved": sum(1 for r in out if r.get("resolution") == "unresolved")}
    return out, report


async def _chunks_from_db() -> list[dict[str, Any]]:
    from sqlalchemy import select

    from ragapp.core.db import session_scope
    from ragapp.modules.ingestion.models import DocumentVersion
    from ragapp.modules.retrieval.models import Chunk

    async with session_scope() as s:
        res = await s.execute(
            select(Chunk.id, Chunk.text, Chunk.chunk_metadata, DocumentVersion.original_filename)
            .join(DocumentVersion, DocumentVersion.id == Chunk.document_version_id)
        )
        return [{"id": i, "text": t, "metadata": m, "filename": f} for i, t, m, f in res.all()]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--dataset", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--chunks", type=Path)
    ap.add_argument("--from-db", action="store_true")
    ap.add_argument("--report", type=Path)
    args = ap.parse_args(argv)
    rows = [json.loads(x) for x in args.dataset.read_text(encoding="utf-8").splitlines() if x.strip()]
    if args.from_db:
        chunks = asyncio.run(_chunks_from_db())
    elif args.chunks:
        chunks = [json.loads(x) for x in args.chunks.read_text(encoding="utf-8").splitlines() if x.strip()]
    else:
        ap.error("need --from-db or --chunks")
    out, report = resolve_rows(rows, chunks)
    args.out.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in out) + "\n", encoding="utf-8")
    if args.report:
        args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"rows={report['rows']} unresolved_rows={report['rows_unresolved']} "
          f"unresolved_evidence={len(report['unresolved_evidence'])} ambiguous={report['ambiguous_sheet_matches']}")
    return 1 if report["rows_unresolved"] else 0


if __name__ == "__main__":
    sys.exit(main())
