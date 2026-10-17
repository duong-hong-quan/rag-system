"""Unit tests for Dynamic Resource Policies and PolicyDecisionEngine."""

import uuid

import pytest

from ragapp.core.policy_engine import (
    PolicyDecisionEngine,
    normalize_project_role_code,
    normalize_system_role_code,
)
from ragapp.modules.auth.schemas import UserProfile


def test_role_code_normalization():
    assert normalize_system_role_code("Super Admin") == "super_admin"
    assert normalize_system_role_code("Admin") == "system_admin"
    assert normalize_system_role_code("Member") == "system_member"
    assert normalize_system_role_code("Viewer") == "system_viewer"
    assert normalize_system_role_code("Unknown") == "system_viewer"

    assert normalize_project_role_code("Owner") == "owner"
    assert normalize_project_role_code("Admin") == "project_admin"
    assert normalize_project_role_code("Editor") == "editor"
    assert normalize_project_role_code("Developer") == "editor"
    assert normalize_project_role_code("Viewer") == "project_viewer"


@pytest.mark.asyncio
async def test_policy_engine_super_admin_bypass():
    user = UserProfile(
        id=str(uuid.uuid4()),
        email="superadmin@tgl-sol.com",
        name="Super Admin",
        role="Super Admin",
        domain="tgl-sol.com",
    )
    # Super admin should be allowed any action
    allowed = await PolicyDecisionEngine.can_do(user, "any:dangerous_action")
    assert allowed is True


@pytest.mark.asyncio
async def test_policy_engine_fallback_project_roles():
    PolicyDecisionEngine.invalidate_cache()

    editor_user = UserProfile(
        id=str(uuid.uuid4()),
        email="dev@tgl-sol.com",
        name="Developer",
        role="Member",
        domain="tgl-sol.com",
    )

    # Editor can read and upload documents
    assert await PolicyDecisionEngine.can_do(
        editor_user, "document:create", project_role="Editor"
    ) is True
    assert await PolicyDecisionEngine.can_do(
        editor_user, "document:read", project_role="Editor"
    ) is True

    # Viewer cannot upload or delete documents
    viewer_user = UserProfile(
        id=str(uuid.uuid4()),
        email="viewer@tgl-sol.com",
        name="Viewer",
        role="Viewer",
        domain="tgl-sol.com",
    )
    assert await PolicyDecisionEngine.can_do(
        viewer_user, "document:delete", project_role="Viewer"
    ) is False
    assert await PolicyDecisionEngine.can_do(
        viewer_user, "document:read", project_role="Viewer"
    ) is True


@pytest.mark.asyncio
async def test_get_and_update_security_matrix_endpoints():
    from unittest.mock import AsyncMock, patch

    from ragapp.modules.auth.admin_router import get_security_matrix, update_security_matrix
    from ragapp.modules.auth.schemas import SecurityMatrixUpdateRequest

    mock_session = AsyncMock()
    admin_user = UserProfile(
        id=str(uuid.uuid4()),
        email="superadmin@tgl-sol.com",
        name="Super Admin",
        role="Super Admin",
        domain="tgl-sol.com",
    )

    fake_matrix_data = {
        "roles": [
            {
                "id": str(uuid.uuid4()),
                "code": "project_viewer",
                "name": "Viewer",
                "scope": "project",
                "is_system_reserved": True,
                "description": "Viewer role",
            }
        ],
        "actions": [
            {
                "code": "document:read",
                "category": "document",
                "name": "Xem tài liệu",
                "description": "Read document",
            }
        ],
        "matrix": {
            "project_viewer": ["document:read"]
        }
    }

    with patch("ragapp.modules.auth.security_repository.SecurityRepository.get_matrix", return_value=fake_matrix_data):
        res = await get_security_matrix(session=mock_session, current_admin=admin_user)
        assert len(res.roles) == 1
        assert res.roles[0].code == "project_viewer"
        assert res.matrix["project_viewer"] == ["document:read"]

    with patch("ragapp.modules.auth.security_repository.SecurityRepository.update_matrix", return_value=fake_matrix_data), \
         patch("ragapp.modules.auth.repository.AuditLogRepository.create", return_value=None):
        req = SecurityMatrixUpdateRequest(matrix={"project_viewer": ["document:read", "rag:query"]})
        updated_res = await update_security_matrix(request=req, session=mock_session, current_admin=admin_user)
        assert updated_res.matrix["project_viewer"] == ["document:read"]

