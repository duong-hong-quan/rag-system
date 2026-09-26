from ragapp.modules.ingestion.jobs import (
    JobStage,
    JobStatus,
    cancel_job,
    create_job,
    get_job,
    list_jobs,
    mark_done,
    mark_running,
    update_job_progress,
)


def test_job_lifecycle():
    job = create_job(project_id="proj-123", filename="test.pdf")
    assert job.status == JobStatus.PENDING
    assert job.stage == JobStage.QUEUED
    assert job.progress == 0
    assert job.filename == "test.pdf"

    # Mark running
    mark_running(job.job_id)
    retrieved = get_job(job.job_id)
    assert retrieved is not None
    assert retrieved.status == JobStatus.RUNNING
    assert retrieved.stage == JobStage.PARSING

    # Update progress
    update_job_progress(
        job.job_id,
        progress=65,
        stage=JobStage.EMBEDDING,
        message="Embedding 10/20 chunks...",
        chunks_processed=10,
        total_chunks=20,
    )
    retrieved = get_job(job.job_id)
    assert retrieved.progress == 65
    assert retrieved.stage == JobStage.EMBEDDING
    assert retrieved.chunks_processed == 10
    assert retrieved.total_chunks == 20

    # Mark done
    mark_done(job.job_id, document_id="doc-1", version_id="ver-1", total_chunks=20)
    retrieved = get_job(job.job_id)
    assert retrieved.status == JobStatus.DONE
    assert retrieved.stage == JobStage.COMPLETED
    assert retrieved.progress == 100
    assert retrieved.document_id == "doc-1"
    assert retrieved.version_id == "ver-1"


def test_job_cancel():
    job = create_job(project_id="proj-cancel", filename="cancel.pdf")
    assert cancel_job(job.job_id) is True
    retrieved = get_job(job.job_id)
    assert retrieved.status == JobStatus.CANCELLED
    assert retrieved.stage == JobStage.CANCELLED

    # Cannot cancel completed job
    done_job = create_job(project_id="proj-done", filename="done.pdf")
    mark_done(done_job.job_id, "d1", "v1")
    assert cancel_job(done_job.job_id) is False


def test_list_jobs_filter():
    j1 = create_job(project_id="proj-A", filename="a.txt")
    j2 = create_job(project_id="proj-B", filename="b.txt")

    jobs_a = list_jobs(project_id="proj-A")
    assert any(j.job_id == j1.job_id for j in jobs_a)
    assert not any(j.job_id == j2.job_id for j in jobs_a)
