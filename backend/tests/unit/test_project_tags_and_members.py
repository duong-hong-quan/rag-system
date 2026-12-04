import uuid
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.identity_project.models import AccessTag, ProjectMember
from ragapp.modules.identity_project.router import (
    create_project_members_batch,
    create_project_tag,
    delete_project_tag,
    list_available_users_for_project,
    list_project_tags,
)
from ragapp.modules.identity_project.schemas import AccessTagCreate, ProjectMemberBatchCreate
from ragapp.modules.ingestion.metadata.access_tags import validate_access_tag


def test_validate_access_tag_custom_and_standard():
    assert validate_access_tag("public") == "public"
    assert validate_access_tag("internal") == "internal"
    assert validate_access_tag("confidential") == "confidential"
    assert validate_access_tag("Billing-Tier2") == "Billing-Tier2"
    assert validate_access_tag("Tech-Support") == "Tech-Support"

    with pytest.raises(ValueError):
        validate_access_tag("")

    with pytest.raises(ValueError):
        validate_access_tag(" " * 5)

    with pytest.raises(ValueError):
        validate_access_tag("a" * 65)


@pytest.mark.asyncio
async def test_list_project_tags():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()

    tag1 = AccessTag(
        id=uuid.uuid4(),
        project_id=None,
        name="public",
        description="Public tag",
        color="success",
    )
    tag2 = AccessTag(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Custom-Tag",
        description="Custom desc",
        color="primary",
    )

    member = ProjectMember(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Alice",
        email="alice@tgl-sol.com",
        role="Developer",
        department="Engineering",
        tags=["public", "Custom-Tag"],
    )

    with (
        patch(
            "ragapp.modules.identity_project.router.AccessTagRepository.list_for_project",
            return_value=[tag1, tag2],
        ),
        patch(
            "ragapp.modules.identity_project.router.ProjectMemberRepository.list_by_project",
            return_value=[member],
        ),
        patch(
            "ragapp.modules.ingestion.repository.DocumentRepository.list_by_project",
            return_value=[],
        ),
    ):
        admin = UserProfile(
            id="usr-1", email="admin@tgl-sol.com", name="Admin", role="Admin", domain="tgl-sol.com"
        )
        results = await list_project_tags(project_id, mock_session, admin)
        assert len(results) == 2
        assert results[0].name == "public"
        assert results[0].members_count == 1
        assert results[1].name == "Custom-Tag"
        assert results[1].is_custom is True


@pytest.mark.asyncio
async def test_create_and_delete_project_tag():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    admin_user = UserProfile(
        id="usr-1",
        email="admin@tgl-sol.com",
        name="Admin User",
        role="Admin",
        domain="tgl-sol.com",
    )

    new_tag = AccessTag(
        id=uuid.uuid4(),
        project_id=project_id,
        name="New-Tag",
        description="A newly created tag",
        color="warning",
    )

    req = AccessTagCreate(
        name="New-Tag",
        description="A newly created tag",
        color="warning",
    )

    with (
        patch("ragapp.modules.identity_project.router.check_project_membership"),
        patch(
            "ragapp.modules.identity_project.router.AccessTagRepository.get_by_project_and_name",
            return_value=None,
        ),
        patch(
            "ragapp.modules.identity_project.router.AccessTagRepository.add",
            return_value=new_tag,
        ),
    ):
        created = await create_project_tag(project_id, req, mock_session, admin_user)
        assert created.name == "New-Tag"
        assert created.description == "A newly created tag"
        assert created.color == "warning"

    # Test deleting custom tag
    with (
        patch("ragapp.modules.identity_project.router.check_project_membership"),
        patch(
            "ragapp.modules.identity_project.router.AccessTagRepository.get",
            return_value=new_tag,
        ),
        patch(
            "ragapp.modules.identity_project.router.AccessTagRepository.delete",
            return_value=True,
        ),
    ):
        del_res = await delete_project_tag(project_id, new_tag.id, mock_session, admin_user)
        assert del_res["status"] == "success"

    # Deleting a system tag (project_id is None) should fail
    system_tag = AccessTag(
        id=uuid.uuid4(),
        project_id=None,
        name="public",
        description="System tag",
    )
    with (
        patch("ragapp.modules.identity_project.router.check_project_membership"),
        patch(
            "ragapp.modules.identity_project.router.AccessTagRepository.get",
            return_value=system_tag,
        ),
    ):
        with pytest.raises(HTTPException) as exc_info:
            await delete_project_tag(project_id, system_tag.id, mock_session, admin_user)
        assert exc_info.value.status_code == 400


@pytest.mark.asyncio
async def test_list_available_users_for_project():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    admin_user = UserProfile(
        id="usr-1",
        email="admin@tgl-sol.com",
        name="Admin User",
        role="Admin",
        domain="tgl-sol.com",
    )

    class MockUser:
        id = uuid.uuid4()
        email = "bob@tgl-sol.com"
        name = "Bob Smith"
        department = "Cloud Dept"
        avatar = None
        system_role = "Member"

    existing_member = ProjectMember(
        id=uuid.uuid4(),
        project_id=project_id,
        name="Admin User",
        email="admin@tgl-sol.com",
        role="Owner",
    )

    with (
        patch("ragapp.modules.identity_project.router.check_project_membership"),
        patch("ragapp.modules.auth.repository.UserRepository.sync_from_project_members"),
        patch(
            "ragapp.modules.auth.repository.UserRepository.list_users",
            return_value=([MockUser()], 1),
        ),
        patch(
            "ragapp.modules.identity_project.router.ProjectMemberRepository.list_by_project",
            return_value=[existing_member],
        ),
    ):
        users = await list_available_users_for_project(project_id, mock_session, admin_user)
        assert len(users) == 1
        assert users[0].email == "bob@tgl-sol.com"
        assert users[0].is_member is False


@pytest.mark.asyncio
async def test_create_project_members_batch():
    mock_session = AsyncMock()
    project_id = uuid.uuid4()
    admin_user = UserProfile(
        id="usr-1",
        email="admin@tgl-sol.com",
        name="Admin User",
        role="Admin",
        domain="tgl-sol.com",
    )

    user1_id = uuid.uuid4()
    user2_id = uuid.uuid4()

    class MockUser1:
        id = user1_id
        email = "alice@tgl-sol.com"
        name = "Alice Nguyen"
        department = "AI Labs"

    class MockUser2:
        id = user2_id
        email = "charlie@tgl-sol.com"
        name = "Charlie Tran"
        department = "DevOps"

    req = ProjectMemberBatchCreate(
        user_ids=[str(user1_id), str(user2_id)],
        role="Developer",
        tags=["public", "internal"],
    )

    with (
        patch("ragapp.modules.identity_project.router.check_project_membership"),
        patch(
            "ragapp.modules.auth.repository.UserRepository.get_by_id",
            side_effect=lambda uid: MockUser1() if uid == user1_id else MockUser2(),
        ),
        patch(
            "ragapp.modules.identity_project.router.ProjectMemberRepository.list_by_project",
            return_value=[],
        ),
        patch(
            "ragapp.modules.identity_project.router.ProjectMemberRepository.add",
            side_effect=lambda m: m,
        ),
        patch("ragapp.modules.notifications.repository.send_notification"),
    ):
        members = await create_project_members_batch(project_id, req, mock_session, admin_user)
        assert len(members) == 2
        assert members[0].email == "alice@tgl-sol.com"
        assert members[0].role == "Developer"
        assert members[0].tags == ["public", "internal"]
        assert members[1].email == "charlie@tgl-sol.com"

