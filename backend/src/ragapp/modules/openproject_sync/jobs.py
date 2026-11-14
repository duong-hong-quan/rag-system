"""OpenProject background synchronization job tracker."""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum

from ragapp.modules.query_pipeline.cache import invalidate_project_query_cache


class SyncJobStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


@dataclass
class OpenProjectSyncJob:
    job_id: str
    project_id: str
    status: SyncJobStatus
    progress: int = 0  # 0 to 100
    message: str = "Đang chuẩn bị tiến trình đồng bộ..."
    tickets_processed: int = 0
    tickets_updated: int = 0
    total_tickets: int = 0
    error: str | None = None
    started_at: datetime = None  # type: ignore
    completed_at: datetime | None = None


_JOBS: dict[str, OpenProjectSyncJob] = {}
_LATEST_PROJECT_JOBS: dict[str, str] = {}  # project_id -> job_id


def create_sync_job(project_id: str) -> OpenProjectSyncJob:
    job_id = str(uuid.uuid4())
    now = datetime.now(UTC)
    job = OpenProjectSyncJob(
        job_id=job_id,
        project_id=project_id,
        status=SyncJobStatus.PENDING,
        progress=0,
        message="Đã khởi tạo job đồng bộ trong nền...",
        started_at=now,
    )
    _JOBS[job_id] = job
    _LATEST_PROJECT_JOBS[project_id] = job_id
    return job


def get_sync_job(job_id: str) -> OpenProjectSyncJob | None:
    return _JOBS.get(job_id)


def get_latest_project_job(project_id: str) -> OpenProjectSyncJob | None:
    job_id = _LATEST_PROJECT_JOBS.get(project_id)
    if not job_id:
        return None
    return _JOBS.get(job_id)


def update_job_progress(
    job_id: str,
    progress: int,
    message: str,
    tickets_processed: int = 0,
    tickets_updated: int = 0,
    total_tickets: int = 0,
) -> None:
    job = _JOBS.get(job_id)
    if not job:
        return
    job.status = SyncJobStatus.RUNNING
    job.progress = min(max(progress, 0), 99)
    job.message = message
    if tickets_processed:
        job.tickets_processed = tickets_processed
    if tickets_updated:
        job.tickets_updated = tickets_updated
    if total_tickets:
        job.total_tickets = total_tickets


def mark_job_done(
    job_id: str,
    tickets_processed: int,
    tickets_updated: int,
    message: str | None = None,
) -> None:
    job = _JOBS.get(job_id)
    if not job:
        return
    job.status = SyncJobStatus.DONE
    job.progress = 100
    job.tickets_processed = tickets_processed
    job.tickets_updated = tickets_updated
    job.completed_at = datetime.now(UTC)
    invalidate_project_query_cache(job.project_id)
    if message:
        job.message = message
    else:
        if tickets_updated > 0:
            job.message = f"Đã đồng bộ thành công {tickets_updated} Work Packages mới/cập nhật."
        else:
            job.message = f"Dữ liệu OpenProject đã mới nhất ({tickets_processed} tickets đã kiểm tra)."


def mark_job_failed(job_id: str, error: str) -> None:
    job = _JOBS.get(job_id)
    if not job:
        return
    job.status = SyncJobStatus.FAILED
    job.error = error
    job.message = f"Đồng bộ thất bại: {error}"
    job.completed_at = datetime.now(UTC)
