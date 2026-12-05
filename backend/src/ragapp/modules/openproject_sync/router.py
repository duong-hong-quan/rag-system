import asyncio
import logging
import os
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select

from ragapp.api.deps import DbSession
from ragapp.core.config import get_settings
from ragapp.core.db import session_scope
from ragapp.core.rbac import ADMIN_ROLES, check_project_membership
from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.auth.security import get_current_user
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
from ragapp.modules.openproject_sync.openproject_client import OpenProjectClient
from ragapp.modules.openproject_sync.schemas import (
    OpenProjectConfigCreate,
    OpenProjectConfigOut,
    OpenProjectServiceStatusResponse,
    OpenProjectTestConnectionRequest,
    OpenProjectTestConnectionResponse,
    SyncJobResponse,
    SyncJobStatusResponse,
    WireGuardConfigResponse,
)
from ragapp.modules.openproject_sync.sync_service import OpenProjectSyncService

logger = logging.getLogger(__name__)


def _mask_api_key(key: str | None) -> str:
    if not key:
        return ""
    if len(key) <= 8:
        return "********"
    return f"{key[:4]}****{key[-4:]}"


router = APIRouter(prefix="/openproject", tags=["openproject"])


@router.get("/service-status", response_model=OpenProjectServiceStatusResponse)
async def get_openproject_service_status(
    current_user: UserProfile = Depends(get_current_user),
) -> OpenProjectServiceStatusResponse:
    """Checks the health and connectivity of the remote OpenProject sync microservice on the permitted IP."""
    sync_service_url = get_settings().openproject_sync_service_url
    if not sync_service_url:
        return OpenProjectServiceStatusResponse(
            is_configured=False,
            service_url=None,
            is_healthy=False,
            service_name=None,
            mode="direct_connection",
            message="Chưa cấu hình OpenProject Sync Service URL (Chế độ kết nối trực tiếp)",
        )

    clean_url = sync_service_url.rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get(f"{clean_url}/health")
            if resp.status_code == 200:
                data = resp.json()
                return OpenProjectServiceStatusResponse(
                    is_configured=True,
                    service_url=clean_url,
                    is_healthy=True,
                    service_name=data.get("service", "openproject-sync-worker"),
                    mode="whitelisted_ip_service",
                    message="Dịch vụ đồng bộ qua dải IP cấp phép đang hoạt động bình thường (Online)",
                )
            return OpenProjectServiceStatusResponse(
                is_configured=True,
                service_url=clean_url,
                is_healthy=False,
                service_name=None,
                mode="whitelisted_ip_service",
                message=f"Dịch vụ đồng bộ phản hồi mã lỗi HTTP {resp.status_code}",
            )
    except Exception as exc:
        return OpenProjectServiceStatusResponse(
            is_configured=True,
            service_url=clean_url,
            is_healthy=False,
            service_name=None,
            mode="whitelisted_ip_service",
            message=f"Không thể kết nối tới dịch vụ đồng bộ IP cấp phép: {str(exc)}",
        )


@router.post("/test-connection", response_model=OpenProjectTestConnectionResponse)
async def test_openproject_connection(
    request: OpenProjectTestConnectionRequest,
    current_user: UserProfile = Depends(get_current_user),
) -> OpenProjectTestConnectionResponse:
    """Verifies connection and credentials with the specified OpenProject instance."""
    base_url = request.base_url.strip() if request.base_url and request.base_url.strip() else "https://community.openproject.org"
    client = OpenProjectClient(base_url=base_url, api_key=request.api_key.strip())
    success, msg, code = await client.test_connection(
        project_identifier=request.openproject_project_identifier.strip()
        if request.openproject_project_identifier
        else None
    )
    return OpenProjectTestConnectionResponse(
        success=success,
        message=msg,
        status_code=code,
    )


@router.post("/config", response_model=OpenProjectConfigOut, status_code=status.HTTP_201_CREATED)
async def save_openproject_config(
    project_id: uuid.UUID,
    request: OpenProjectConfigCreate,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> OpenProjectConfigOut:
    """Creates or updates OpenProject connection settings for a given project."""
    await check_project_membership(
        project_id=project_id,
        user=current_user,
        session=session,
        allowed_roles=ADMIN_ROLES,
        action="openproject:config",
    )

    project = await ProjectRepository(session).get(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Unknown project_id")

    stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
    result = await session.execute(stmt)
    config = result.scalar_one_or_none()

    base_url = (
        request.base_url.strip()
        if request.base_url and request.base_url.strip()
        else (config.base_url if config and config.base_url else "https://community.openproject.org")
    )
    identifier = (
        request.openproject_project_identifier.strip()
        if request.openproject_project_identifier and request.openproject_project_identifier.strip()
        else (config.openproject_project_identifier if config and config.openproject_project_identifier else (project.name.lower().replace(" ", "-") if project.name else str(project_id)))
    )

    if config is None:
        config = OpenProjectConfig(
            id=uuid.uuid4(),
            project_id=project_id,
            base_url=base_url,
            api_key=request.api_key.strip(),
            openproject_project_identifier=identifier,
            is_active=request.is_active,
            wireguard_conf=request.wireguard_conf,
        )
        session.add(config)
    else:
        config.base_url = base_url
        if request.api_key and request.api_key.strip():
            config.api_key = request.api_key.strip()
        config.openproject_project_identifier = identifier
        config.is_active = request.is_active
        if request.wireguard_conf is not None:
            config.wireguard_conf = request.wireguard_conf

    await session.commit()
    await session.refresh(config)

    if config.wireguard_conf:
        _write_wg_conf_to_disk(config.wireguard_conf)

    return OpenProjectConfigOut(
        id=str(config.id),
        project_id=str(config.project_id),
        base_url=config.base_url,
        api_key=_mask_api_key(config.api_key),
        openproject_project_identifier=config.openproject_project_identifier,
        is_active=config.is_active,
        wireguard_conf=config.wireguard_conf,
        last_synced_at=config.last_synced_at,
        created_at=config.created_at,
    )


@router.get("/config/{project_id}", response_model=OpenProjectConfigOut)
async def get_openproject_config(
    project_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> OpenProjectConfigOut:
    await check_project_membership(
        project_id=project_id,
        user=current_user,
        session=session,
        allowed_roles=ADMIN_ROLES,
        action="openproject:read",
    )
    stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
    result = await session.execute(stmt)
    config = result.scalar_one_or_none()

    if config is None:
        raise HTTPException(status_code=404, detail="No OpenProject configuration found for this project")

    return OpenProjectConfigOut(
        id=str(config.id),
        project_id=str(config.project_id),
        base_url=config.base_url,
        api_key=_mask_api_key(config.api_key),
        openproject_project_identifier=config.openproject_project_identifier,
        is_active=config.is_active,
        wireguard_conf=config.wireguard_conf,
        last_synced_at=config.last_synced_at,
        created_at=config.created_at,
    )


def _write_wg_conf_to_disk(conf_content: str) -> bool:
    """Safely saves WireGuard configuration to disk for Docker or host WireGuard client."""
    candidates = [
        os.getenv("WIREGUARD_CONF_PATH"),
        "/etc/wireguard/wg0.conf",
        "/app/wireguard/wg0.conf",
        "infra/docker/wireguard/wg0.conf",
        "wireguard/wg0.conf",
    ]
    for path_str in candidates:
        if not path_str:
            continue
        try:
            target_path = Path(path_str)
            target_path.parent.mkdir(parents=True, exist_ok=True)
            target_path.write_text(conf_content, encoding="utf-8")
            try:
                os.chmod(target_path, 0o600)
            except Exception:
                logger.debug("Could not restrict permissions of the config file", exc_info=True)
            return True
        except Exception:
            logger.warning("Could not write the config file; trying the next path", exc_info=True)
            continue
    return False


@router.post("/vpn-config", response_model=WireGuardConfigResponse)
async def upload_wireguard_config(
    session: DbSession,
    project_id: Annotated[uuid.UUID, Form()],
    file: UploadFile = File(...),
    current_user: UserProfile = Depends(get_current_user),
) -> WireGuardConfigResponse:
    """Uploads a WireGuard configuration (.conf) file for OpenProject private VPN sync."""
    await check_project_membership(
        project_id=project_id,
        user=current_user,
        session=session,
        allowed_roles=ADMIN_ROLES,
        action="openproject:config",
    )
    content_bytes = await file.read()
    try:
        content_text = content_bytes.decode("utf-8")
    except UnicodeDecodeError:
        raise HTTPException(status_code=400, detail="File cấu hình WireGuard phải có định dạng văn bản UTF-8 (.conf)") from None

    clean_content = content_text.strip()
    if not clean_content:
        raise HTTPException(status_code=400, detail="File cấu hình WireGuard rỗng")

    # Find or create config for this project
    stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
    result = await session.execute(stmt)
    config = result.scalar_one_or_none()

    if config is None:
        config = OpenProjectConfig(
            id=uuid.uuid4(),
            project_id=project_id,
            base_url="https://openproject.internal",
            api_key="",
            openproject_project_identifier=str(project_id),
            is_active=True,
            wireguard_conf=clean_content,
        )
        session.add(config)
    else:
        config.wireguard_conf = clean_content

    await session.commit()
    await session.refresh(config)

    _write_wg_conf_to_disk(clean_content)

    # Filter preview lines (hide private keys for basic safety)
    preview_lines = []
    for line in clean_content.splitlines():
        if line.strip().startswith("#"):
            continue
        if "PrivateKey" in line:
            preview_lines.append("PrivateKey = ********** (hidden for security)")
        else:
            preview_lines.append(line)
        if len(preview_lines) >= 8:
            break
    preview = "\n".join(preview_lines)

    return WireGuardConfigResponse(
        status="success",
        message=f"Đã lưu thành công cấu hình WireGuard VPN từ file {file.filename}",
        has_config=True,
        preview=preview,
        updated_at=datetime.now(UTC),
    )


@router.get("/vpn-config/{project_id}", response_model=WireGuardConfigResponse)
async def get_wireguard_config_status(
    project_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> WireGuardConfigResponse:
    """Checks whether a WireGuard VPN configuration exists for this project."""
    await check_project_membership(
        project_id=project_id,
        user=current_user,
        session=session,
        allowed_roles=ADMIN_ROLES,
        action="openproject:read",
    )
    stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
    result = await session.execute(stmt)
    config = result.scalar_one_or_none()

    if not config or not config.wireguard_conf:
        return WireGuardConfigResponse(
            status="not_found",
            message="Chưa có file cấu hình WireGuard VPN nào được cài đặt.",
            has_config=False,
            preview=None,
            updated_at=None,
        )

    preview_lines = []
    for line in config.wireguard_conf.splitlines():
        if line.strip().startswith("#"):
            continue
        if "PrivateKey" in line:
            preview_lines.append("PrivateKey = ********** (hidden for security)")
        else:
            preview_lines.append(line)
        if len(preview_lines) >= 8:
            break

    return WireGuardConfigResponse(
        status="success",
        message="Cấu hình WireGuard VPN đang hoạt động.",
        has_config=True,
        preview="\n".join(preview_lines),
        updated_at=config.created_at,
    )


@router.delete("/vpn-config/{project_id}", response_model=WireGuardConfigResponse)
async def delete_wireguard_config(
    project_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> WireGuardConfigResponse:
    """Removes the WireGuard VPN configuration for this project."""
    await check_project_membership(
        project_id=project_id,
        user=current_user,
        session=session,
        allowed_roles=ADMIN_ROLES,
        action="openproject:config",
    )
    stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
    result = await session.execute(stmt)
    config = result.scalar_one_or_none()

    if config and config.wireguard_conf:
        config.wireguard_conf = None
        await session.commit()

    return WireGuardConfigResponse(
        status="success",
        message="Đã xóa cấu hình WireGuard VPN.",
        has_config=False,
        preview=None,
        updated_at=None,
    )



async def _run_sync_task(job_id: str, project_id: uuid.UUID) -> None:
    try:
        update_job_progress(job_id, 10, "Đang kết nối cơ sở dữ liệu và nạp cấu hình...")
        async with session_scope() as session:
            stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
            result = await session.execute(stmt)
            config = result.scalar_one_or_none()

            if config is None or not config.base_url or not config.api_key:
                mark_job_failed(
                    job_id,
                    "Chưa cấu hình thông tin kết nối OpenProject cho dự án này. Vui lòng cấu hình URL và API Key trong phần Cài đặt Đồng bộ.",
                )
                return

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
            config.last_synced_at = datetime.now(UTC)
            await session.commit()

            mark_job_done(job_id, processed, updated)
    except Exception as exc:
        mark_job_failed(job_id, str(exc))


@router.post("/sync/{project_id}", response_model=SyncJobResponse, status_code=status.HTTP_202_ACCEPTED)
async def trigger_manual_sync(
    project_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> SyncJobResponse:
    """Dispatches OpenProject synchronization job in the background and returns immediately."""
    await check_project_membership(
        project_id=project_id,
        user=current_user,
        session=session,
        allowed_roles=ADMIN_ROLES,
        action="openproject:sync",
    )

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
async def get_sync_job_status(
    job_id: str,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> SyncJobStatusResponse:
    """Polls status, progress percentage, and message of a specific synchronization job."""
    job = get_sync_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job {job_id} not found")
    await check_project_membership(
        project_id=uuid.UUID(job.project_id), user=current_user, session=session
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


@router.get("/sync/status/{project_id}", response_model=SyncJobStatusResponse)
async def get_latest_sync_status(
    project_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> SyncJobStatusResponse:
    """Returns the latest synchronization job status for a project."""
    await check_project_membership(project_id=project_id, user=current_user, session=session)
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

