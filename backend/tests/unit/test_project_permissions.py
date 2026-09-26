import uuid
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from ragapp.core.security import CallerIdentity, verify_project_access
from ragapp.modules.identity_project.models import Project, ProjectMember


@pytest.mark.asyncio
async def test_admin_has_unrestricted_access():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    admin_caller = CallerIdentity(
        user_id="admin@tgl-sol.com",
        access_tags=["public", "internal", "confidential"],
        email="admin@tgl-sol.com",
        role="Admin",
    )

    tags = await verify_project_access(project_id, admin_caller, mock_session)
    assert "confidential" in tags


@pytest.mark.asyncio
async def test_unauthorized_user_raises_403():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    project = Project(id=project_id, name="Secret Project")

    unauthorized_caller = CallerIdentity(
        user_id="stranger@tgl-sol.com",
        access_tags=["public", "internal"],
        email="stranger@tgl-sol.com",
        role="Member",
    )

    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=project), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.get_by_project_and_email", return_value=None):
        with pytest.raises(HTTPException) as exc:
            await verify_project_access(project_id, unauthorized_caller, mock_session)
        assert exc.value.status_code == 403
        assert "chưa được cấp quyền" in exc.value.detail


@pytest.mark.asyncio
async def test_authorized_member_allowed_and_tags_merged():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    project = Project(id=project_id, name="Active Project")
    member = ProjectMember(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Developer One",
        email="dev1@tgl-sol.com",
        role="Developer",
        tags=["Tier-2", "Billing-Internal"],
        status="active",
    )

    authorized_caller = CallerIdentity(
        user_id="dev1@tgl-sol.com",
        access_tags=["public", "internal"],
        email="dev1@tgl-sol.com",
        role="Member",
    )

    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=project), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.get_by_project_and_email", return_value=member):
        effective_tags = await verify_project_access(project_id, authorized_caller, mock_session)
        assert "public" in effective_tags
        assert "Tier-2" in effective_tags
        assert "Billing-Internal" in effective_tags
