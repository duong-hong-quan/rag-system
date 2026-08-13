"""Async job runner for ingestion, started on FastAPI `BackgroundTasks`.

Known scaling limit (plan §5): in-memory job status won't survive a process
restart and won't scale across multiple workers — flagged upgrade path is
Celery/RQ/Arq + Redis; not needed at capstone scale/single-worker deployment.
"""

import uuid
from dataclasses import dataclass
from enum import StrEnum


class JobStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


@dataclass
class IngestionJob:
    job_id: str
    status: JobStatus
    document_id: str | None = None
    version_id: str | None = None
    error: str | None = None


_JOBS: dict[str, IngestionJob] = {}


def create_job() -> IngestionJob:
    job = IngestionJob(job_id=str(uuid.uuid4()), status=JobStatus.PENDING)
    _JOBS[job.job_id] = job
    return job


def get_job(job_id: str) -> IngestionJob | None:
    return _JOBS.get(job_id)


def mark_running(job_id: str) -> None:
    _JOBS[job_id].status = JobStatus.RUNNING


def mark_done(job_id: str, document_id: str, version_id: str) -> None:
    job = _JOBS[job_id]
    job.status = JobStatus.DONE
    job.document_id = document_id
    job.version_id = version_id


def mark_failed(job_id: str, error: str) -> None:
    job = _JOBS[job_id]
    job.status = JobStatus.FAILED
    job.error = error
