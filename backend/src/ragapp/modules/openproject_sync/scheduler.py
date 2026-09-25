"""Background scheduler running 15-minute periodic OpenProject ticket syncs."""

import asyncio
import logging

from sqlalchemy import select

from ragapp.core.db import session_scope
from ragapp.modules.openproject_sync.models import OpenProjectConfig
from ragapp.modules.openproject_sync.sync_service import OpenProjectSyncService

logger = logging.getLogger(__name__)

SYNC_INTERVAL_SECONDS = 900  # 15 minutes


async def sync_all_active_openproject_configs() -> None:
    """Queries all active OpenProject configurations and triggers ticket synchronization."""
    async with session_scope() as session:
        result = await session.execute(
            select(OpenProjectConfig).where(OpenProjectConfig.is_active.is_(True))
        )
        configs = list(result.scalars().all())

        if not configs:
            return

        sync_service = OpenProjectSyncService(session)
        for config in configs:
            try:
                processed, updated = await sync_service.sync_project_tickets(
                    config.project_id, config
                )
                logger.info(
                    "OpenProject sync completed for project %s: %d processed, %d updated",
                    config.project_id,
                    processed,
                    updated,
                )
            except Exception as exc:
                logger.error(
                    "Failed OpenProject sync for project %s: %s",
                    config.project_id,
                    exc,
                )


async def start_openproject_cron_scheduler() -> None:
    """Async loop running every 15 minutes to trigger OpenProject data sync."""
    while True:
        try:
            await sync_all_active_openproject_configs()
        except Exception as exc:
            logger.error("Error in OpenProject cron scheduler loop: %s", exc)
        await asyncio.sleep(SYNC_INTERVAL_SECONDS)
