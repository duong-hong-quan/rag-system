"""Caller identity -> access-tag resolution.

MVP simplification (documented open risk in the implementation plan): a static
user->tags table stands in for enterprise SSO/IAM, which is out of scope. Every
retriever and the ingestion metadata extractor must agree on this tag vocabulary.
"""

import uuid
from dataclasses import dataclass

from fastapi import Header, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.core.config import get_settings

# Identity->access-tag directory for default users and simulation personas.
_USER_ACCESS_TAGS: dict[str, list[str]] = {
    "demo-user": ["public", "internal"],
    "demo-admin": ["public", "internal", "confidential"],
    "u1": ["public", "internal", "CS-Frontline", "Tier-1 CS"],
    "u2": ["public", "internal", "CS-Frontline", "Billing-Tier2", "Confidential"],
    "u3": ["public", "internal"],
    "u4": ["public"],
}


_GLOBAL_ADMIN_IDS = ("demo-admin", "admin@tgl-sol.com", "admin@tgl-sol.net")


@dataclass(frozen=True)
class CallerIdentity:
    user_id: str
    access_tags: list[str]
    email: str | None = None
    role: str = "Member"


async def resolve_caller_identity(
    authorization: str | None = Header(default=None),
    x_user_id: str = Header(default="demo-user"),
    x_access_tags: str | None = Header(default=None),
) -> CallerIdentity:
    """FastAPI dependency: resolves the caller's allowed access tags.

    A valid JWT Bearer token is authoritative: its tags come from the token (or the role
    default) and `x-access-tags` can only narrow them. Without a token, `x-user-id` /
    `x-access-tags` and the static user directory are honoured only when header identity is
    enabled (development/test); in production the request is rejected with 401.
    """
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        if token:
            try:
                from ragapp.modules.auth.security import verify_access_token

                payload = verify_access_token(token)
                email = payload.get("email")
                user_id = email or payload.get("sub") or x_user_id
                role = payload.get("role", "Member")
                tags = payload.get("access_tags")
                if not tags:
                    if role == "Admin":
                        tags = ["public", "internal", "confidential"]
                    else:
                        tags = ["public", "internal"]
                if x_access_tags:
                    # The header may only NARROW what the token grants (e.g. to preview a
                    # lower-privileged view); it can never add tags the token does not carry.
                    requested = {t.strip() for t in x_access_tags.split(",") if t.strip()}
                    if requested:
                        tags = [t for t in tags if t in requested]
                return CallerIdentity(user_id=user_id, access_tags=tags, email=email, role=role)
            except HTTPException:
                raise
            except Exception as e:
                raise HTTPException(status_code=401, detail=f"Invalid authentication token: {e}") from e

    # No valid Bearer token: header identity is a dev/test convenience only. In production
    # an unauthenticated caller must not be able to name its own user or access tags.
    if not get_settings().header_identity_enabled:
        raise HTTPException(status_code=401, detail="Authentication required")

    if x_access_tags:
        tags = [t.strip() for t in x_access_tags.split(",") if t.strip()]
        if tags:
            return CallerIdentity(
                user_id=x_user_id,
                access_tags=tags,
                email=x_user_id if "@" in x_user_id else None,
                role="Admin" if x_user_id == "demo-admin" else "Member",
            )

    tags = _USER_ACCESS_TAGS.get(x_user_id)
    if tags is None:
        raise HTTPException(status_code=401, detail=f"Unknown user_id: {x_user_id}")
    return CallerIdentity(
        user_id=x_user_id,
        access_tags=tags,
        email=x_user_id if "@" in x_user_id else None,
        role="Admin" if x_user_id == "demo-admin" else "Member",
    )


async def verify_project_access(
    project_id: uuid.UUID,
    caller: CallerIdentity,
    session: AsyncSession,
) -> list[str]:
    """Verifies that the caller has authorization to access and query the specified project.

    - Global Admins (role == "Admin" or admin email) have access across all projects.
    - Demo users ('demo-user', 'demo-admin') maintain backward-compatibility access for simulation.
    - Logged-in corporate users MUST be registered as an active ProjectMember in the project.
      Returns the effective access tags (merging caller tags with any project-assigned tags).
    - Raises HTTPException 403 Forbidden if the user is unauthorized.
    """
    # 1. Global Admin bypass
    if caller.role == "Admin" or caller.user_id in _GLOBAL_ADMIN_IDS:
        return caller.access_tags

    # 2. Check project existence
    from ragapp.modules.identity_project.repository import (
        ProjectMemberRepository,
        ProjectRepository,
    )

    project = await ProjectRepository(session).get(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Dự án không tồn tại")

    # 3. For demo-user simulation / unauthenticated requests in demo mode
    if caller.user_id == "demo-user":
        return caller.access_tags

    # 4. Check active membership in the project
    user_email = caller.email or caller.user_id
    member_repo = ProjectMemberRepository(session)
    member = await member_repo.get_by_project_and_email(project_id, user_email)

    if not member or member.status != "active":
        raise HTTPException(
            status_code=403,
            detail=(
                f"Tài khoản '{user_email}' chưa được cấp quyền truy cập vào dự án '{project.name}'. "
                f"Vui lòng liên hệ Quản trị viên (Admin) của dự án để được cấp quyền."
            ),
        )

    # 5. Merge member-specific access tags if configured
    effective_tags = set(caller.access_tags)
    if member.tags:
        effective_tags.update(member.tags)
    return list(effective_tags)


def may_query_all_projects(caller: CallerIdentity) -> bool:
    """Whether a query may run without a project, i.e. search every project's documents.

    Only global admins may. Everyone else must name a project, so that membership is checked.
    `demo-user` keeps working where header identity is enabled (development/test only).
    """
    if caller.role == "Admin" or caller.user_id in _GLOBAL_ADMIN_IDS:
        return True
    return caller.user_id == "demo-user" and get_settings().header_identity_enabled
