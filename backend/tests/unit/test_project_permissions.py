import uuid
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

import ragapp.modules.ingestion.models  # noqa: F401
import ragapp.modules.retrieval.models  # noqa: F401
from ragapp.core.rbac import (
    ADMIN_ROLES,
    ROLE_ADMIN,
    ROLE_DEVELOPER,
    ROLE_OWNER,
    check_project_membership,
    is_global_admin,
)
from ragapp.core.security import CallerIdentity, verify_project_access
from ragapp.modules.auth.schemas import UserProfile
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


def test_is_global_admin():
    admin_user = UserProfile(
        id="1", email="user@tgl-sol.com", name="Admin", role="Admin", domain="tgl-sol.com"
    )
    assert is_global_admin(admin_user) is True

    specific_admin = UserProfile(
        id="2", email="admin@tgl-sol.com", name="Lead", role="Member", domain="tgl-sol.com"
    )
    assert is_global_admin(specific_admin) is True

    regular_user = UserProfile(
        id="3", email="john@tgl-sol.com", name="John", role="Member", domain="tgl-sol.com"
    )
    assert is_global_admin(regular_user) is False


@pytest.mark.asyncio
async def test_rbac_global_admin_bypasses():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    admin_user = UserProfile(
        id="1", email="admin@tgl-sol.com", name="Admin", role="Admin", domain="tgl-sol.com"
    )
    res = await check_project_membership(project_id, admin_user, mock_session, allowed_roles=ADMIN_ROLES)
    assert res is None


@pytest.mark.asyncio
async def test_rbac_project_not_found():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    user = UserProfile(
        id="2", email="user@tgl-sol.com", name="User", role="Member", domain="tgl-sol.com"
    )
    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=None):
        with pytest.raises(HTTPException) as exc:
            await check_project_membership(project_id, user, mock_session)
        assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_rbac_unauthorized_member():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    project = Project(id=project_id, name="Test Project", created_by_email="other@tgl-sol.com")
    user = UserProfile(
        id="2", email="user@tgl-sol.com", name="User", role="Member", domain="tgl-sol.com"
    )
    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=project), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.get_by_project_and_email", return_value=None):
        with pytest.raises(HTTPException) as exc:
            await check_project_membership(project_id, user, mock_session)
        assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_rbac_insufficient_role():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    project = Project(id=project_id, name="Test Project")
    user = UserProfile(
        id="2", email="dev@tgl-sol.com", name="Dev", role="Member", domain="tgl-sol.com"
    )
    member = ProjectMember(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Dev",
        email="dev@tgl-sol.com",
        role=ROLE_DEVELOPER,
        status="active",
    )
    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=project), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.get_by_project_and_email", return_value=member):
        with pytest.raises(HTTPException) as exc:
            await check_project_membership(project_id, user, mock_session, allowed_roles=ADMIN_ROLES)
        assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_rbac_allowed_role():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    project = Project(id=project_id, name="Test Project")
    user = UserProfile(
        id="2", email="lead@tgl-sol.com", name="Lead", role="Member", domain="tgl-sol.com"
    )
    member = ProjectMember(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Lead",
        email="lead@tgl-sol.com",
        role=ROLE_ADMIN,
        status="active",
    )
    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=project), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.get_by_project_and_email", return_value=member):
        res = await check_project_membership(project_id, user, mock_session, allowed_roles=ADMIN_ROLES)
        assert res is not None
        assert res.role == ROLE_ADMIN


@pytest.mark.asyncio
async def test_rbac_creator_auto_owner():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    user = UserProfile(
        id="2", email="creator@tgl-sol.com", name="Creator", role="Member", domain="tgl-sol.com"
    )
    project = Project(id=project_id, name="Test Project", created_by_email="creator@tgl-sol.com")
    new_member = ProjectMember(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Creator",
        email="creator@tgl-sol.com",
        role=ROLE_OWNER,
        status="active",
    )
    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=project), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.get_by_project_and_email", return_value=None), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.add", return_value=new_member):
        res = await check_project_membership(project_id, user, mock_session, allowed_roles=ADMIN_ROLES)
        assert res is not None
        assert res.role == ROLE_OWNER


@pytest.mark.asyncio
async def test_viewer_role_rejected_for_reindex_and_delete():
    from unittest.mock import MagicMock

    from ragapp.core.policy_engine import PolicyDecisionEngine
    from ragapp.core.rbac import EDITOR_ROLES, ROLE_VIEWER

    PolicyDecisionEngine.invalidate_cache()
    mock_session = AsyncMock()
    mock_result = MagicMock()
    mock_result.all.return_value = []
    mock_session.execute.return_value = mock_result

    project_id = uuid.uuid4()
    project = Project(id=project_id, name="Test Project")
    user = UserProfile(
        id="viewer-1", email="viewer@tgl-sol.com", name="Viewer User", role="Viewer", domain="tgl-sol.com"
    )
    viewer_member = ProjectMember(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Viewer User",
        email="viewer@tgl-sol.com",
        role=ROLE_VIEWER,
        status="active",
    )
    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=project), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.get_by_project_and_email", return_value=viewer_member):
        # Viewer must be rejected for document:reindex
        with pytest.raises(HTTPException) as exc_reindex:
            await check_project_membership(
                project_id, user, mock_session, allowed_roles=EDITOR_ROLES, action="document:reindex"
            )
        assert exc_reindex.value.status_code == 403

        # Viewer must be rejected for document:delete
        with pytest.raises(HTTPException) as exc_delete:
            await check_project_membership(
                project_id, user, mock_session, allowed_roles=ADMIN_ROLES, action="document:delete"
            )
        assert exc_delete.value.status_code == 403

        # Viewer must be rejected for openproject:sync
        with pytest.raises(HTTPException) as exc_sync:
            await check_project_membership(
                project_id, user, mock_session, allowed_roles=ADMIN_ROLES, action="openproject:sync"
            )
        assert exc_sync.value.status_code == 403


@pytest.mark.asyncio
async def test_editor_role_allowed_for_reindex_rejected_for_delete():
    from unittest.mock import MagicMock

    from ragapp.core.policy_engine import PolicyDecisionEngine
    from ragapp.core.rbac import EDITOR_ROLES, ROLE_EDITOR

    PolicyDecisionEngine.invalidate_cache()
    mock_session = AsyncMock()
    mock_result = MagicMock()
    mock_result.all.return_value = []
    mock_session.execute.return_value = mock_result

    project_id = uuid.uuid4()
    project = Project(id=project_id, name="Test Project")
    user = UserProfile(
        id="editor-1", email="editor@tgl-sol.com", name="Editor User", role="Member", domain="tgl-sol.com"
    )
    editor_member = ProjectMember(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Editor User",
        email="editor@tgl-sol.com",
        role=ROLE_EDITOR,
        status="active",
    )
    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=project), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.get_by_project_and_email", return_value=editor_member):
        # Editor is allowed for document:reindex
        member = await check_project_membership(
            project_id, user, mock_session, allowed_roles=EDITOR_ROLES, action="document:reindex"
        )
        assert member is not None
        assert member.role == ROLE_EDITOR

        # Editor is rejected for document:delete
        with pytest.raises(HTTPException) as exc_delete:
            await check_project_membership(
                project_id, user, mock_session, allowed_roles=ADMIN_ROLES, action="document:delete"
            )
        assert exc_delete.value.status_code == 403


@pytest.mark.asyncio
async def test_get_my_project_permissions():
    from unittest.mock import MagicMock

    from ragapp.core.policy_engine import PolicyDecisionEngine
    from ragapp.core.rbac import ROLE_EDITOR, ROLE_VIEWER
    from ragapp.modules.identity_project.router import get_my_project_permissions

    PolicyDecisionEngine.invalidate_cache()
    mock_session = AsyncMock()
    mock_result = MagicMock()
    mock_result.all.return_value = []
    mock_session.execute.return_value = mock_result

    project_id = uuid.uuid4()
    project = Project(id=project_id, name="Permissions Project")

    # 1. Super Admin
    super_admin = UserProfile(
        id="sa-1", email="superadmin@tgl-sol.com", name="Super Admin", role="Super Admin", domain="tgl-sol.com"
    )
    res_sa = await get_my_project_permissions(project_id, mock_session, super_admin)
    assert res_sa.actions == ["*"]
    assert res_sa.role == "super_admin"

    # 2. Viewer
    viewer_user = UserProfile(
        id="v-1", email="viewer@tgl-sol.com", name="Viewer User", role="Member", domain="tgl-sol.com"
    )
    viewer_member = ProjectMember(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Viewer User",
        email="viewer@tgl-sol.com",
        role=ROLE_VIEWER,
        status="active",
    )
    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=project), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.get_by_project_and_email", return_value=viewer_member):
        res_v = await get_my_project_permissions(project_id, mock_session, viewer_user)
        assert "document:read" in res_v.actions
        assert "document:reindex" not in res_v.actions
        assert "document:delete" not in res_v.actions

    # 3. Editor
    editor_user = UserProfile(
        id="e-1", email="editor@tgl-sol.com", name="Editor User", role="Member", domain="tgl-sol.com"
    )
    editor_member = ProjectMember(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Editor User",
        email="editor@tgl-sol.com",
        role=ROLE_EDITOR,
        status="active",
    )
    with patch("ragapp.modules.identity_project.repository.ProjectRepository.get", return_value=project), \
         patch("ragapp.modules.identity_project.repository.ProjectMemberRepository.get_by_project_and_email", return_value=editor_member):
        res_e = await get_my_project_permissions(project_id, mock_session, editor_user)
        assert "document:read" in res_e.actions
        assert "document:reindex" in res_e.actions
        assert "document:delete" not in res_e.actions


