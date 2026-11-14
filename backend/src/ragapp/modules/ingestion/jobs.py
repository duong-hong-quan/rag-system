import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import StrEnum


class JobStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"
    CANCELLED = "cancelled"


class JobStage(StrEnum):
    QUEUED = "queued"
    PARSING = "parsing"
    STORAGE = "storage"
    CHUNKING = "chunking"
    EMBEDDING = "embedding"
    INDEXING = "indexing"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


@dataclass
class IngestionJob:
    job_id: str
    status: JobStatus
    project_id: str = ""
    filename: str = ""
    stage: JobStage = JobStage.QUEUED
    progress: int = 0
    message: str = "Đang chờ trong hàng đợi..."
    total_chunks: int = 0
    chunks_processed: int = 0
    document_id: str | None = None
    version_id: str | None = None
    error: str | None = None
    created_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    updated_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())


class JobCancelledError(Exception):
    """Raised when an active ingestion job has been cancelled by the user."""


_JOBS: dict[str, IngestionJob] = {}
MAX_TRACKED_JOBS = 200
_TERMINAL_STATUSES = frozenset({JobStatus.DONE, JobStatus.FAILED, JobStatus.CANCELLED})


def _prune_jobs(max_jobs: int = MAX_TRACKED_JOBS) -> None:
    """Evicts oldest terminal jobs so the in-memory tracker stays bounded."""
    if len(_JOBS) <= max_jobs:
        return
    terminal_jobs = sorted(
        (j for j in _JOBS.values() if j.status in _TERMINAL_STATUSES),
        key=lambda j: j.updated_at,
    )
    overflow = len(_JOBS) - max_jobs
    for stale in terminal_jobs[:overflow]:
        _JOBS.pop(stale.job_id, None)


def create_job(project_id: str = "", filename: str = "") -> IngestionJob:
    job = IngestionJob(
        job_id=str(uuid.uuid4()),
        project_id=project_id,
        filename=filename,
        status=JobStatus.PENDING,
        stage=JobStage.QUEUED,
        progress=0,
        message="Đang chờ trong hàng đợi xử lý...",
    )
    _JOBS[job.job_id] = job
    _prune_jobs()
    return job


def get_job(job_id: str) -> IngestionJob | None:
    return _JOBS.get(job_id)


def is_job_cancelled(job_id: str) -> bool:
    job = _JOBS.get(job_id)
    return job is not None and job.status == JobStatus.CANCELLED


def list_jobs(project_id: str | None = None, limit: int = 50) -> list[IngestionJob]:
    """Returns recent jobs, newest first, optionally filtered by project_id."""
    jobs = list(_JOBS.values())
    if project_id:
        jobs = [j for j in jobs if j.project_id == project_id]
    jobs.sort(key=lambda j: j.created_at, reverse=True)
    return jobs[:limit]


def update_job_progress(
    job_id: str,
    progress: int,
    stage: JobStage | str,
    message: str,
    chunks_processed: int = 0,
    total_chunks: int = 0,
) -> None:
    job = _JOBS.get(job_id)
    if not job or job.status == JobStatus.CANCELLED:
        return
    job.progress = max(0, min(100, progress))
    if isinstance(stage, JobStage):
        job.stage = stage
    else:
        try:
            job.stage = JobStage(stage)
        except ValueError:
            job.stage = JobStage.RUNNING if hasattr(JobStage, "RUNNING") else JobStage.PARSING
    job.message = message
    if total_chunks > 0:
        job.total_chunks = total_chunks
    if chunks_processed > 0:
        job.chunks_processed = chunks_processed
    job.updated_at = datetime.now(UTC).isoformat()


def mark_running(job_id: str, message: str = "Bắt đầu xử lý tài liệu...") -> None:
    job = _JOBS.get(job_id)
    if not job or job.status == JobStatus.CANCELLED:
        return
    job.status = JobStatus.RUNNING
    job.stage = JobStage.PARSING
    job.progress = max(job.progress, 10)
    job.message = message
    job.updated_at = datetime.now(UTC).isoformat()


def mark_done(
    job_id: str,
    document_id: str,
    version_id: str | None,
    total_chunks: int = 0,
    message: str = "Hoàn tất lập chỉ mục vector!",
) -> None:
    job = _JOBS.get(job_id)
    if not job or job.status == JobStatus.CANCELLED:
        return
    job.status = JobStatus.DONE
    job.stage = JobStage.COMPLETED
    job.progress = 100
    job.document_id = document_id
    job.version_id = version_id
    if total_chunks > 0:
        job.total_chunks = total_chunks
        job.chunks_processed = total_chunks
    job.message = message
    job.updated_at = datetime.now(UTC).isoformat()


def mark_failed(job_id: str, error: str) -> None:
    job = _JOBS.get(job_id)
    if not job or job.status == JobStatus.CANCELLED:
        return
    job.status = JobStatus.FAILED
    job.stage = JobStage.FAILED
    job.progress = 100
    job.error = error
    job.message = f"Thất bại: {error}"
    job.updated_at = datetime.now(UTC).isoformat()


def cancel_job(job_id: str) -> bool:
    job = _JOBS.get(job_id)
    if not job:
        return False
    if job.status in (JobStatus.DONE, JobStatus.FAILED):
        return False
    job.status = JobStatus.CANCELLED
    job.stage = JobStage.CANCELLED
    job.message = "Tiến trình đã bị hủy bởi người dùng."
    job.updated_at = datetime.now(UTC).isoformat()
    return True
