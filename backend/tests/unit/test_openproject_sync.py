"""Unit tests for OpenProject synchronization module."""

import pytest
from ragapp.modules.openproject_sync.formatter import (
    format_project_summary_to_markdown,
    format_work_package_to_markdown,
)
from ragapp.modules.openproject_sync.openproject_client import OpenProjectClient


def test_format_work_package_to_markdown():
    wp = {
        "id": 101,
        "subject": "Refactor authentication flow",
        "type": "Task",
        "status": "In Progress",
        "priority": "High",
        "assignee": "John Doe",
        "author": "Jane Smith",
        "description": "Implement OAuth2 JWT validation with refresh tokens.",
        "created_at": "2026-09-01T10:00:00Z",
        "updated_at": "2026-09-02T12:00:00Z",
    }
    comments = [
        {
            "author": "John Doe",
            "text": "Draft PR is up for review.",
            "created_at": "2026-09-02T11:00:00Z",
        }
    ]

    markdown = format_work_package_to_markdown(wp, comments)
    assert "# Ticket #101: Refactor authentication flow" in markdown
    assert "**Type**: Task | **Status**: In Progress | **Priority**: High" in markdown
    assert "**Assignee**: John Doe" in markdown
    assert "Implement OAuth2 JWT validation with refresh tokens." in markdown
    assert "## Activity & Comments" in markdown
    assert "### Comment 1 by John Doe (2026-09-02T11:00:00Z)" in markdown
    assert "Draft PR is up for review." in markdown


def test_format_project_summary_to_markdown():
    work_packages = [
        {"id": 101, "subject": "Refactor auth", "type": "Task", "status": "In Progress", "priority": "High", "assignee": "Alice"},
        {"id": 102, "subject": "UI setting bug", "type": "Bug", "status": "Tested", "priority": "Normal", "assignee": "Bob"},
    ]
    summary_md = format_project_summary_to_markdown(work_packages, "test-proj")
    assert "# Project Master Summary: Báo Cáo Tổng Hợp" in summary_md
    assert "(test-proj)" in summary_md
    assert "**Total Work Packages / Tổng số Công việc & Tickets**: 2" in summary_md
    assert "| #101 | Task | In Progress | High | Alice | Refactor auth |" in summary_md

    assert "| #102 | Bug | Tested | Normal | Bob | UI setting bug |" in summary_md


@pytest.mark.asyncio
async def test_openproject_mock_fetch_work_packages():
    client = OpenProjectClient(
        base_url="mock://openproject",
        api_key="mock",
    )

    work_packages = await client.fetch_work_packages(project_identifier="test-project")
    assert len(work_packages) >= 2
    assert work_packages[0]["id"] == 101
    assert "subject" in work_packages[0]


def test_openproject_config_schemas():
    """Verify schemas serialize and retain api_key and identifier."""
    from datetime import datetime, timezone
    from ragapp.modules.openproject_sync.schemas import (
        OpenProjectConfigCreate,
        OpenProjectConfigOut,
    )

    create_data = OpenProjectConfigCreate(
        base_url="https://openproject.tgl-sol.com",
        api_key="secret-token-12345",
        openproject_project_identifier="rag-core",
        is_active=True,
    )
    assert create_data.base_url == "https://openproject.tgl-sol.com"
    assert create_data.api_key == "secret-token-12345"
    assert create_data.openproject_project_identifier == "rag-core"
    assert create_data.is_active is True

    # Test optional api_key on update
    update_data = OpenProjectConfigCreate(
        base_url="https://openproject.tgl-sol.com",
        openproject_project_identifier="rag-core",
    )
    assert update_data.api_key == ""

    # Test output schema includes api_key
    now = datetime.now(timezone.utc)
    out = OpenProjectConfigOut(
        id="cfg-1",
        project_id="proj-1",
        base_url="https://openproject.tgl-sol.com",
        api_key="secret-token-12345",
        openproject_project_identifier="rag-core",
        is_active=True,
        last_synced_at=now,
        created_at=now,
    )
    dumped = out.model_dump()
    assert dumped["api_key"] == "secret-token-12345"
    assert dumped["openproject_project_identifier"] == "rag-core"
    assert dumped["is_active"] is True


def test_sanitize_to_ascii_email():
    from ragapp.modules.openproject_sync.openproject_client import sanitize_to_ascii_email

    assert sanitize_to_ascii_email("Dương Hồng Quân") == "quan.duong@tgl-sol.com"
    assert sanitize_to_ascii_email("Nguyễn Văn A") == "a.nguyen@tgl-sol.com"
    assert sanitize_to_ascii_email("Alice Smith", domain="custom.com") == "smith.alice@custom.com"
    # Never ends in @openproject.internal
    assert not sanitize_to_ascii_email("Bob Jones").endswith("@openproject.internal")


@pytest.mark.asyncio
async def test_fetch_project_members_mock():
    client = OpenProjectClient(base_url="mock://openproject", api_key="mock")
    members = await client.fetch_project_members("test-project")
    assert len(members) >= 2
    for m in members:
        assert m["email"].endswith("@tgl-sol.com")
        assert m["role"] in ("Project Admin", "Developer", "Project Lead", "Reader", "Member", "QA Engineer")



def test_sync_jobs_tracker():
    from ragapp.modules.openproject_sync.jobs import (
        create_sync_job,
        get_latest_project_job,
        get_sync_job,
        mark_job_done,
        mark_job_failed,
        update_job_progress,
        SyncJobStatus,
    )

    proj_id = "test-proj-123"
    job = create_sync_job(proj_id)
    assert job.status == SyncJobStatus.PENDING
    assert job.progress == 0

    retrieved = get_sync_job(job.job_id)
    assert retrieved is not None
    assert retrieved.job_id == job.job_id

    latest = get_latest_project_job(proj_id)
    assert latest is not None
    assert latest.job_id == job.job_id

    update_job_progress(job.job_id, 45, "Processing items...", tickets_processed=5, total_tickets=10)
    assert job.status == SyncJobStatus.RUNNING
    assert job.progress == 45
    assert job.tickets_processed == 5

    mark_job_done(job.job_id, 10, 2)
    assert job.status == SyncJobStatus.DONE
    assert job.progress == 100
    assert job.tickets_updated == 2
    assert job.completed_at is not None



