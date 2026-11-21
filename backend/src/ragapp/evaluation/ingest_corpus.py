"""Ingest the evaluation corpus directly (no HTTP/auth) into the configured database + S3.

Used by CI (thesis-eval workflow) and for local reproduction. Idempotent per project name:
re-running with the same project reuses the project and skips identical file versions.

  python -m ragapp.evaluation.ingest_corpus --corpus /path/to/corpus --project thesis-eval

Access tag per file comes from `--tag-map` (JSON {filename: tag}) or the defaults below.
"""
from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path

from sqlalchemy import select

from ragapp.core.db import session_scope
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.modules.identity_project.models import Project
from ragapp.modules.ingestion.chunking.fixed_window import FixedWindowChunker
from ragapp.modules.ingestion.pipeline import IngestionPipeline

SUPPORTED = {".docx", ".xlsx", ".pdf", ".md", ".txt"}
DEFAULT_TAGS = {
    "[OPEN EX MOS] Spec.xlsx": "internal",
    "BÁO CÁO TASK TỐI ƯU PERFORMANCE ORDER.xlsx": "internal",
    "Task tối ưu trang order.docx": "internal",
    "Bản sao của Transfer MOS BE.docx": "confidential",
    "EVIDENCE SECURITY RISK OPEN-EX ECO SYSTEM.docx": "confidential",
}


async def ingest(corpus: Path, project_name: str, tag_map: dict[str, str]) -> dict:
    files = sorted(p for p in corpus.rglob("*") if p.is_file() and p.suffix.lower() in SUPPORTED)
    if not files:
        raise SystemExit(f"no ingestible files under {corpus}")
    report = {"project": project_name, "files": []}
    async with session_scope() as session:
        project = (await session.execute(select(Project).where(Project.name == project_name))).scalar_one_or_none()
        if project is None:
            project = Project(name=project_name, description="thesis evaluation corpus")
            session.add(project)
            await session.flush()
        pipeline = IngestionPipeline(session, FixedWindowChunker(), get_embedder())
        for p in files:
            tag = tag_map.get(p.name, "internal")
            version = await pipeline.ingest(project.id, p.name, p.read_bytes(), tag)
            report["files"].append({"file": p.name, "access_tag": tag, "version_id": str(version.id)})
            print(f"ingested {p.name} [{tag}]")
        await session.commit()
        report["project_id"] = str(project.id)
    return report


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--corpus", type=Path, required=True)
    ap.add_argument("--project", default="thesis-eval")
    ap.add_argument("--tag-map", type=Path)
    ap.add_argument("--out", type=Path)
    a = ap.parse_args()
    tags = dict(DEFAULT_TAGS)
    if a.tag_map:
        tags.update(json.loads(a.tag_map.read_text(encoding="utf-8")))
    rep = asyncio.run(ingest(a.corpus, a.project, tags))
    if a.out:
        a.out.parent.mkdir(parents=True, exist_ok=True)
        a.out.write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
