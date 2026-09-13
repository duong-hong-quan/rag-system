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

