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
    assert "| #101 | Task | In Progress | High | Alice | N/A | Refactor auth |" in summary_md
    assert "| #102 | Bug | Tested | Normal | Bob | N/A | UI setting bug |" in summary_md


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


@pytest.mark.asyncio
async def test_openproject_fetch_work_packages_multi_page_pagination(monkeypatch):
    """Verify client follows OpenProject nextByOffset HAL links beyond the 100-ticket first page."""
    import httpx

    def make_wp(wp_id: int):
        return {
            "id": wp_id,
            "subject": f"Ticket {wp_id}",
            "description": {"raw": f"Description for ticket {wp_id}"},
            "createdAt": "2026-09-01T00:00:00Z",
            "updatedAt": "2026-09-02T00:00:00Z",
            "_links": {
                "type": {"title": "Task"},
                "status": {"title": "Open"},
                "priority": {"title": "Normal"},
                "assignee": {"title": "Developer"},
                "author": {"title": "Lead"},
            },
        }

    page1_elements = [make_wp(i) for i in range(1, 101)]  # 100 tickets
    page2_elements = [make_wp(i) for i in range(101, 151)]  # 50 tickets

    async def mock_get(self, url, **kwargs):
        url_str = str(url)
        if "activities" in url_str:
            return httpx.Response(200, json={"_embedded": {"elements": []}})
        if "offset=1" in url_str or ("offset" not in url_str and "memberships" not in url_str):
            return httpx.Response(
                200,
                json={
                    "total": 150,
                    "count": 100,
                    "pageSize": 100,
                    "offset": 1,
                    "_links": {
                        "nextByOffset": {
                            "href": "/api/v3/projects/my-proj/work_packages?offset=2&pageSize=100"
                        }
                    },
                    "_embedded": {"elements": page1_elements},
                },
            )
        elif "offset=2" in url_str:
            return httpx.Response(
                200,
                json={
                    "total": 150,
                    "count": 50,
                    "pageSize": 100,
                    "offset": 2,
                    "_links": {},
                    "_embedded": {"elements": page2_elements},
                },
            )
        return httpx.Response(404)

    monkeypatch.setattr(httpx.AsyncClient, "get", mock_get)

    client = OpenProjectClient(
        base_url="https://live-openproject.example.com",
        api_key="valid-api-key",
    )
    work_packages = await client.fetch_work_packages("my-proj")

    assert len(work_packages) == 150
    assert work_packages[0]["id"] == 1
    assert work_packages[99]["id"] == 100
    assert work_packages[100]["id"] == 101
    assert work_packages[149]["id"] == 150


@pytest.mark.asyncio
async def test_openproject_fetch_work_packages_fallback_pagination(monkeypatch):
    """Verify client handles pagination when next link is missing but total indicates more items."""
    import httpx

    def make_wp(wp_id: int):
        return {
            "id": wp_id,
            "subject": f"Ticket {wp_id}",
            "description": {"raw": "Desc"},
            "_links": {},
        }

    page1_elements = [make_wp(i) for i in range(1, 101)]
    page2_elements = [make_wp(i) for i in range(101, 125)]

    async def mock_get(self, url, **kwargs):
        url_str = str(url)
        if "activities" in url_str:
            return httpx.Response(200, json={"_embedded": {"elements": []}})
        if "offset=1" in url_str:
            return httpx.Response(
                200,
                json={
                    "total": 124,
                    "count": 100,
                    "pageSize": 100,
                    "offset": 1,
                    "_links": {},  # Server omitted nextByOffset
                    "_embedded": {"elements": page1_elements},
                },
            )
        elif "offset=2" in url_str:
            return httpx.Response(
                200,
                json={
                    "total": 124,
                    "count": 24,
                    "pageSize": 100,
                    "offset": 2,
                    "_links": {},
                    "_embedded": {"elements": page2_elements},
                },
            )
        return httpx.Response(404)

    monkeypatch.setattr(httpx.AsyncClient, "get", mock_get)

    client = OpenProjectClient(
        base_url="https://live-openproject.example.com",
        api_key="valid-api-key",
    )
    work_packages = await client.fetch_work_packages("my-proj")

    assert len(work_packages) == 124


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
    from ragapp.modules.openproject_sync.openproject_client import (
        parse_member_name_and_department,
        sanitize_to_ascii_email,
    )

    # Department stripping and clean name separation
    clean, dept = parse_member_name_and_department("Đặng Cloud Solutions Department")
    assert clean == "Đặng"
    assert dept == "Cloud Solutions Department"

    clean_tam, dept_tam = parse_member_name_and_department("Thị Mỹ Tâm Quality Management Department")
    assert clean_tam == "Thị Mỹ Tâm"
    assert dept_tam == "Quality Management Department"

    clean_long, dept_long = parse_member_name_and_department("Long Hải TNF Unit")
    assert clean_long == "Long Hải"
    assert dept_long == "TNF Unit"

    clean_duy, dept_duy = parse_member_name_and_department("Duy Anh BA Unit")
    assert clean_duy == "Duy Anh"
    assert dept_duy == "BA Unit"

    # Corporate email generation without department prefix
    assert sanitize_to_ascii_email("Đặng Cloud Solutions Department") == "dang@tgl-sol.com"
    assert sanitize_to_ascii_email("Thị Mỹ Tâm Quality Management Department") == "tam.thi@tgl-sol.com"
    assert sanitize_to_ascii_email("Long Hải TNF Unit") == "hai.long@tgl-sol.com"
    assert sanitize_to_ascii_email("Duy Anh BA Unit") == "anh.duy@tgl-sol.com"
    assert sanitize_to_ascii_email("Quang Thiện BA Unit") == "thien.quang@tgl-sol.com"
    assert sanitize_to_ascii_email("Nhật Hào Cloud Solutions Department") == "hao.nhat@tgl-sol.com"

    # Standard names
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


@pytest.mark.asyncio
async def test_fetch_project_members_live_api(monkeypatch):
    """Verify fetch_project_members correctly queries OpenProject projects and memberships endpoint."""
    import httpx

    async def mock_get(self, url, **kwargs):
        url_str = str(url)
        if "/api/v3/roles" in url_str:
            return httpx.Response(200, json={"_embedded": {"elements": [{"id": 1, "name": "Project Lead"}]}})
        if "/api/v3/projects/live-proj" in url_str:
            return httpx.Response(
                200,
                json={
                    "id": 42,
                    "identifier": "live-proj",
                    "_links": {
                        "memberships": {
                            "href": "/api/v3/memberships?filters=%5B%7B%22project%22%3A%7B%22operator%22%3A%22%3D%22%2C%22values%22%3A%5B%2242%22%5D%7D%7D%5D"
                        }
                    },
                },
            )
        if "/api/v3/memberships" in url_str:
            return httpx.Response(
                200,
                json={
                    "_embedded": {
                        "elements": [
                            {
                                "_links": {
                                    "principal": {"href": "/api/v3/users/10", "title": "Tran Van D"},
                                    "roles": {"href": "/api/v3/roles/1", "title": "Project Lead"},
                                }
                            }
                        ]
                    },
                    "_links": {},
                },
            )
        if "/api/v3/users/10" in url_str:
            return httpx.Response(200, json={"email": "d.tran@tgl-sol.com"})
        return httpx.Response(404)

    monkeypatch.setattr(httpx.AsyncClient, "get", mock_get)

    client = OpenProjectClient(base_url="https://live-openproject.example.com", api_key="secret")
    members = await client.fetch_project_members("live-proj")

    assert len(members) == 1
    assert members[0]["name"] == "Tran Van D"
    assert members[0]["email"] == "d.tran@tgl-sol.com"
    assert members[0]["role"] == "Project Lead"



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



