#!/usr/bin/env python3
"""CLI utility to reindex documents by reading original files from MinIO / S3.

Usage:
    # Reindex all documents in the entire system:
    python scripts/reindex_from_minio.py --all

    # Reindex all documents for a specific project:
    python scripts/reindex_from_minio.py --project-id <UUID>

    # Reindex a specific document:
    python scripts/reindex_from_minio.py --document-id <UUID>
"""

import argparse
import asyncio
import sys
import uuid
from pathlib import Path

# Add backend/src to path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend" / "src"))

from sqlalchemy import select  # noqa: E402

import ragapp.persistence  # noqa: E402,F401  (registers every ORM mapper)
from ragapp.core.db import session_scope  # noqa: E402
from ragapp.embedding.sbert_embedder import get_embedder  # noqa: E402
from ragapp.modules.ingestion.chunking.fixed_window import (  # noqa: E402
    FixedWindowChunker,
)
from ragapp.modules.ingestion.models import Document  # noqa: E402
from ragapp.modules.ingestion.pipeline import IngestionPipeline  # noqa: E402
from ragapp.modules.ingestion.repository import DocumentRepository  # noqa: E402


async def reindex_main(
    all_docs: bool = False,
    project_id: uuid.UUID | None = None,
    document_id: uuid.UUID | None = None,
) -> None:
    async with session_scope() as session:
        pipeline = IngestionPipeline(session, FixedWindowChunker(), get_embedder())
        doc_repo = DocumentRepository(session)

        if document_id:
            doc = await doc_repo.get_with_versions(document_id)
            docs = [doc] if doc is not None else []
        elif project_id:
            docs = await doc_repo.list_by_project(project_id)
        elif all_docs:
            result = await session.execute(select(Document))
            docs = list(result.scalars().all())
        else:
            print("Vui lòng chỉ định --all, --project-id <UUID>, hoặc --document-id <UUID>")
            return

        print(f"Tìm thấy {len(docs)} tài liệu cần reindex.")
        for idx, doc in enumerate(docs, start=1):
            print(f"[{idx}/{len(docs)}] Đang reindex: '{doc.title}' (ID: {doc.id})...")
            try:
                total_chunks = await pipeline.reindex_document(doc.id)
                print(f"    -> Hoàn tất: {total_chunks} đoạn vector chuẩn đã được nạp lại.")
            except Exception as e:
                print(f"    -> LỖI: {e}")

        print("Hoàn tất quy trình reindex!")


def main() -> None:
    parser = argparse.ArgumentParser(description="Reindex documents from MinIO")
    parser.add_argument("--all", action="store_true", help="Reindex all documents in the system")
    parser.add_argument("--project-id", type=uuid.UUID, help="Reindex all documents for a project UUID")
    parser.add_argument("--document-id", type=uuid.UUID, help="Reindex a single document UUID")

    args = parser.parse_args()
    if not (args.all or args.project_id or args.document_id):
        parser.print_help()
        sys.exit(1)
    asyncio.run(reindex_main(all_docs=args.all, project_id=args.project_id, document_id=args.document_id))


if __name__ == "__main__":
    main()
