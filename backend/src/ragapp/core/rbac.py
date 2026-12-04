"""Role-Based Access Control (RBAC) and project permission utilities."""

import uuid
from collections.abc import Iterable

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.identity_project.models import ProjectMember
from ragapp.modules.identity_project.repository import (
    ProjectMemberRepository,
    ProjectRepository,
)

# Role definitions
ROLE_OWNER = "Owner"
ROLE_ADMIN = "Admin"
ROLE_EDITOR = "Editor"
ROLE_MEMBER = "Member"
ROLE_DEVELOPER = "Developer"
ROLE_VIEWER = "Viewer"

OWNER_ROLES: set[str] = {ROLE_OWNER}
ADMIN_ROLES: set[str] = {ROLE_OWNER, ROLE_ADMIN}
EDITOR_ROLES: set[str] = {ROLE_OWNER, ROLE_ADMIN, ROLE_MEMBER, ROLE_EDITOR, ROLE_DEVELOPER}
VIEWER_ROLES: set[str] = {
    ROLE_OWNER,
    ROLE_ADMIN,
    ROLE_MEMBER,
    ROLE_EDITOR,
    ROLE_DEVELOPER,
    ROLE_VIEWER,
}


def is_global_admin(user: UserProfile) -> bool:
    """Checks whether the user holds global system admin privileges."""
    return user.role in ("Admin", "Super Admin") or user.email.lower() in (
        "superadmin@tgl-sol.com",
        "admin@tgl-sol.com",
        "admin@tgl-sol.net",
        "demo-admin",
    )


async def check_project_membership(
    project_id: uuid.UUID,
    user: UserProfile,
    session: AsyncSession,
    allowed_roles: set[str] | None = None,
    action: str | None = None,
) -> ProjectMember | None:
    """Verifies that the user has an active membership and permission in the project.

    Evaluates dynamic resource policies via PolicyDecisionEngine if action is provided,
    and falls back to allowed_roles set verification.
    Global Admins bypass this check and return None.
    Raises HTTPException(404) if the project does not exist.
    Raises HTTPException(403) if unauthorized.
    """
    if is_global_admin(user):
        return None

    # Check project existence
    project = await ProjectRepository(session).get(project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dự án không tồn tại.",
        )

    # Check member entry
    user_email = user.email.strip().lower()
    member = await ProjectMemberRepository(session).get_by_project_and_email(
        project_id, user_email
    )

    # Also check if user was the recorded creator
    if not member and project.created_by_email and project.created_by_email.strip().lower() == user_email:
        # Auto-create Owner member if missing for legacy projects
        member = await ProjectMemberRepository(session).add(
            ProjectMember(
                project_id=project_id,
                name=user.name,
                email=user_email,
                role=ROLE_OWNER,
                department=user.department,
                tags=["Owner", "Admin", "confidential", "internal", "public"],
                status="active",
            )
        )
        await session.commit()
        return member

    if not member or member.status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Tài khoản '{user_email}' chưa được cấp quyền truy cập vào dự án '{project.name}'.",
        )

    # Dynamic Resource Policy Check
    if action is not None:
        from ragapp.core.policy_engine import PolicyDecisionEngine

        allowed = await PolicyDecisionEngine.can_do(
            user=user,
            action=action,
            resource_urn=f"project:{project_id}",
            project_role=member.role,
            session=session,
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Tài khoản có vai trò '{member.role}' trong dự án. "
                    f"Thao tác '{action}' bị từ chối bởi chính sách bảo mật."
                ),
            )

    # Static Role Set Fallback Check
    if allowed_roles is not None and member.role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Tài khoản có vai trò '{member.role}' trong dự án. "
                f"Thao tác này yêu cầu quyền: {', '.join(sorted(allowed_roles))}."
            ),
        )

    return member


# Tags every signed-in member can read; anything else must be granted on the membership.
# Mirrors the filter that retrieval applies (see core.security.verify_project_access).
DEFAULT_MEMBER_TAGS: frozenset[str] = frozenset({"public", "internal"})


def readable_tags(member: ProjectMember | None) -> set[str] | None:
    """Access tags readable through a membership. None means unrestricted (global admin,
    for whom check_project_membership returns no membership row)."""
    if member is None:
        return None
    return set(DEFAULT_MEMBER_TAGS) | set(member.tags or [])


def can_read_tags(allowed: set[str] | None, required: Iterable[str]) -> bool:
    return allowed is None or set(required) <= allowed
