"""FastAPI router for OpenProject configuration and manual synchronization."""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from ragapp.api.deps import DbSession
from ragapp.modules.identity_project.repository import ProjectRepository
from ragapp.modules.openproject_sync.models import OpenProjectConfig
from ragapp.modules.openproject_sync.schemas import (
    OpenProjectConfigCreate,
    OpenProjectConfigOut,
    SyncTriggerResponse,
)
from ragapp.modules.openproject_sync.sync_service import OpenProjectSyncService

router = APIRouter(prefix="/openproject", tags=["openproject"])


@router.post("/config", response_model=OpenProjectConfigOut, status_code=status.HTTP_201_CREATED)
async def save_openproject_config(
    project_id: uuid.UUID,
    request: OpenProjectConfigCreate,
    session: DbSession,
) -> OpenProjectConfigOut:
    """Creates or updates OpenProject connection settings for a given project."""
    if await ProjectRepository(session).get(project_id) is None:
        raise HTTPException(status_code=404, detail="Unknown project_id")

    stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
    result = await session.execute(stmt)
    config = result.scalar_one_or_none()

    if config is None:
        config = OpenProjectConfig(
            id=uuid.uuid4(),
            project_id=project_id,
            base_url=request.base_url,
            api_key=request.api_key,
            openproject_project_identifier=request.openproject_project_identifier,
            is_active=request.is_active,
        )
        session.add(config)
    else:
        config.base_url = request.base_url
        config.api_key = request.api_key
        config.openproject_project_identifier = request.openproject_project_identifier
        config.is_active = request.is_active

    await session.commit()

    return OpenProjectConfigOut(
        id=str(config.id),
        project_id=str(config.project_id),
        base_url=config.base_url,
        openproject_project_identifier=config.openproject_project_identifier,
        is_active=config.is_active,
        last_synced_at=config.last_synced_at,
        created_at=config.created_at,
    )


@router.get("/config/{project_id}", response_model=OpenProjectConfigOut)
async def get_openproject_config(
    project_id: uuid.UUID, session: DbSession
) -> OpenProjectConfigOut:
    stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
    result = await session.execute(stmt)
    config = result.scalar_one_or_none()

    if config is None:
        raise HTTPException(status_code=404, detail="No OpenProject configuration found for this project")

    return OpenProjectConfigOut(
        id=str(config.id),
        project_id=str(config.project_id),
        base_url=config.base_url,
        openproject_project_identifier=config.openproject_project_identifier,
        is_active=config.is_active,
        last_synced_at=config.last_synced_at,
        created_at=config.created_at,
    )


@router.post("/sync/{project_id}", response_model=SyncTriggerResponse)
async def trigger_manual_sync(
    project_id: uuid.UUID, session: DbSession
) -> SyncTriggerResponse:
    """Manually triggers OpenProject ticket synchronization for a project."""
    stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
    result = await session.execute(stmt)
    config = result.scalar_one_or_none()

    if config is None:
        # If no config saved, create default mock config for immediate dev testing
        config = OpenProjectConfig(
            id=uuid.uuid4(),
            project_id=project_id,
            base_url="mock://openproject.internal",
            api_key="mock",
            openproject_project_identifier=str(project_id),
            is_active=True,
        )
        session.add(config)
        await session.flush()

    sync_service = OpenProjectSyncService(session)
    processed, updated = await sync_service.sync_project_tickets(project_id, config)

    return SyncTriggerResponse(
        status="success",
        tickets_processed=processed,
        tickets_updated=updated,
        synced_at=datetime.now(timezone.utc),
    )
