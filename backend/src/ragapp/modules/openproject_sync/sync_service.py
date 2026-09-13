"""Synchronization service for OpenProject tickets."""

import hashlib
import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.modules.ingestion.chunking.fixed_window import FixedWindowChunker
from ragapp.modules.ingestion.pipeline import IngestionPipeline
from ragapp.modules.openproject_sync.formatter import format_work_package_to_markdown
from ragapp.modules.openproject_sync.models import OpenProjectConfig, OpenProjectSyncRecord
from ragapp.modules.openproject_sync.openproject_client import OpenProjectClient


class OpenProjectSyncService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def sync_project_tickets(
        self, project_id: uuid.UUID, config: OpenProjectConfig
    ) -> tuple[int, int]:
        """Synchronizes OpenProject tickets for a given project.

        Returns (tickets_processed, tickets_updated).
        """
        client = OpenProjectClient(config.base_url, config.api_key)
        work_packages = await client.fetch_work_packages(config.openproject_project_identifier)

        pipeline = IngestionPipeline(self._session, FixedWindowChunker(), get_embedder())
        tickets_processed = 0
        tickets_updated = 0

        for wp in work_packages:
            wp_id = wp.get("id")
            if not wp_id:
                continue

            tickets_processed += 1
            comments = wp.get("comments")
            markdown_content = format_work_package_to_markdown(wp, comments)
            file_bytes = markdown_content.encode("utf-8")
            content_hash = hashlib.sha256(file_bytes).hexdigest()

            # Check existing sync record
            stmt = select(OpenProjectSyncRecord).where(
                OpenProjectSyncRecord.project_id == project_id,
                OpenProjectSyncRecord.work_package_id == int(wp_id),
            )
            result = await self._session.execute(stmt)
            record = result.scalar_one_or_none()

            filename = f"openproject_ticket_{wp_id}.md"

            if record is not None:
                # Idempotency check: if content_hash has not changed, skip
                if record.content_hash == content_hash:
                    continue

                # Content changed -> append a new DocumentVersion to the existing Document
                version = await pipeline.ingest(
                    project_id=project_id,
                    filename=filename,
                    file_bytes=file_bytes,
                    access_tag="internal",
                    document_id=record.document_id,
                )
                record.latest_version_id = version.id
                record.content_hash = content_hash
                record.synced_at = datetime.now(timezone.utc)
                tickets_updated += 1
            else:
                # New ticket -> create a new Document in the project
                version = await pipeline.ingest(
                    project_id=project_id,
                    filename=filename,
                    file_bytes=file_bytes,
                    access_tag="internal",
                    document_id=None,
                )
                new_record = OpenProjectSyncRecord(
                    id=uuid.uuid4(),
                    project_id=project_id,
                    work_package_id=int(wp_id),
                    document_id=version.document_id,
                    latest_version_id=version.id,
                    content_hash=content_hash,
                    synced_at=datetime.now(timezone.utc),
                )
                self._session.add(new_record)
                tickets_updated += 1

        config.last_synced_at = datetime.now(timezone.utc)
        await self._session.commit()

        return tickets_processed, tickets_updated
