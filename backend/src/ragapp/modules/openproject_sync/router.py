import asyncio
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from ragapp.api.deps import DbSession
from ragapp.core.db import session_scope
from ragapp.modules.identity_project.repository import ProjectRepository
from ragapp.modules.openproject_sync.jobs import (
    create_sync_job,
    get_latest_project_job,
    get_sync_job,
    mark_job_done,
    mark_job_failed,
    update_job_progress,
)
from ragapp.modules.openproject_sync.models import OpenProjectConfig
from ragapp.modules.openproject_sync.schemas import (
    OpenProjectConfigCreate,
    OpenProjectConfigOut,
    SyncJobResponse,
    SyncJobStatusResponse,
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
            base_url=request.base_url.strip(),
            api_key=request.api_key.strip(),
            openproject_project_identifier=request.openproject_project_identifier.strip(),
            is_active=request.is_active,
        )
        session.add(config)
    else:
        config.base_url = request.base_url.strip()
        if request.api_key and request.api_key.strip():
            config.api_key = request.api_key.strip()
        config.openproject_project_identifier = request.openproject_project_identifier.strip()
        config.is_active = request.is_active

    await session.commit()
    await session.refresh(config)

    return OpenProjectConfigOut(
        id=str(config.id),
        project_id=str(config.project_id),
        base_url=config.base_url,
        api_key=config.api_key,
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
        api_key=config.api_key,
        openproject_project_identifier=config.openproject_project_identifier,
        is_active=config.is_active,
        last_synced_at=config.last_synced_at,
        created_at=config.created_at,
    )


async def _run_sync_task(job_id: str, project_id: uuid.UUID) -> None:
    try:
        update_job_progress(job_id, 10, "Đang kết nối cơ sở dữ liệu và nạp cấu hình...")
        async with session_scope() as session:
            stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
            result = await session.execute(stmt)
            config = result.scalar_one_or_none()

            if config is None:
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

            def on_progress(pct: int, msg: str, processed: int, updated: int, total: int) -> None:
                update_job_progress(
                    job_id=job_id,
                    progress=pct,
                    message=msg,
                    tickets_processed=processed,
                    tickets_updated=updated,
                    total_tickets=total,
                )

            sync_service = OpenProjectSyncService(session)
            update_job_progress(job_id, 20, "Đang kết nối OpenProject API...")
            processed, updated = await sync_service.sync_project_tickets(
                project_id, config, progress_callback=on_progress
            )

            # Persist last_synced_at into the database
            config.last_synced_at = datetime.now(timezone.utc)
            await session.commit()

            mark_job_done(job_id, processed, updated)
    except Exception as exc:
        mark_job_failed(job_id, str(exc))


@router.post("/sync/{project_id}", response_model=SyncJobResponse, status_code=status.HTTP_202_ACCEPTED)
async def trigger_manual_sync(
    project_id: uuid.UUID,
) -> SyncJobResponse:
    """Dispatches OpenProject synchronization job in the background and returns immediately."""
    job = create_sync_job(str(project_id))
    asyncio.create_task(_run_sync_task(job.job_id, project_id))

    return SyncJobResponse(
        job_id=job.job_id,
        project_id=job.project_id,
        status=job.status,
        progress=job.progress,
        message=job.message,
    )


@router.get("/sync/jobs/{job_id}", response_model=SyncJobStatusResponse)
async def get_sync_job_status(job_id: str) -> SyncJobStatusResponse:
    """Polls status, progress percentage, and message of a specific synchronization job."""
    job = get_sync_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job {job_id} not found")

    return SyncJobStatusResponse(
        job_id=job.job_id,
        project_id=job.project_id,
        status=job.status,
        progress=job.progress,
        message=job.message,
        tickets_processed=job.tickets_processed,
        tickets_updated=job.tickets_updated,
        total_tickets=job.total_tickets,
        error=job.error,
        started_at=job.started_at,
        completed_at=job.completed_at,
    )


@router.get("/sync/status/{project_id}", response_model=SyncJobStatusResponse)
async def get_latest_sync_status(project_id: uuid.UUID) -> SyncJobStatusResponse:
    """Returns the latest synchronization job status for a project."""
    job = get_latest_project_job(str(project_id))
    if not job:
        return SyncJobStatusResponse(
            job_id="",
            project_id=str(project_id),
            status="idle",
            progress=0,
            message="Chưa có tiến trình đồng bộ nào.",
        )

    return SyncJobStatusResponse(
        job_id=job.job_id,
        project_id=job.project_id,
        status=job.status,
        progress=job.progress,
        message=job.message,
        tickets_processed=job.tickets_processed,
        tickets_updated=job.tickets_updated,
        total_tickets=job.total_tickets,
        error=job.error,
        started_at=job.started_at,
        completed_at=job.completed_at,
    )

