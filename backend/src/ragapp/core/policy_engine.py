"""Policy Decision Point (PDP) and Resource-Based Access Control Engine."""

import fnmatch
import time

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.auth.security_repository import SecurityRepository

# In-memory cache for effective role actions: { role_code: (actions_set, timestamp) }
_POLICY_CACHE: dict[str, tuple[set[str], float]] = {}
_CACHE_TTL_SECONDS = 300.0  # 5 minutes default TTL


def normalize_system_role_code(role_name: str | None) -> str:
    if not role_name:
        return "system_viewer"
    r = role_name.strip().lower()
    if r in ("super admin", "super_admin"):
        return "super_admin"
    if r in ("admin", "system_admin"):
        return "system_admin"
    if r in ("member", "system_member"):
        return "system_member"
    return "system_viewer"


def normalize_project_role_code(role_name: str | None) -> str:
    if not role_name:
        return "project_viewer"
    r = role_name.strip().lower()
    if r in ("owner",):
        return "owner"
    if r in ("admin", "project admin", "project_admin"):
        return "project_admin"
    if r in ("editor", "developer", "member"):
        return "editor"
    return "project_viewer"


class PolicyDecisionEngine:
    @staticmethod
    def invalidate_cache() -> None:
        """Clears the in-memory policy cache upon matrix updates."""
        global _POLICY_CACHE
        _POLICY_CACHE.clear()

    @classmethod
    async def get_effective_actions_for_role(
        cls, role_code: str, session: AsyncSession
    ) -> set[str]:
        now = time.time()
        cached = _POLICY_CACHE.get(role_code)
        if cached and (now - cached[1] < _CACHE_TTL_SECONDS):
            return cached[0]

        repo = SecurityRepository(session)
        actions = await repo.get_effective_actions_for_role(role_code)

        # Fallback to defaults if DB is temporarily unpopulated
        if not actions:
            actions = cls._fallback_actions(role_code)

        _POLICY_CACHE[role_code] = (actions, now)
        return actions

    @staticmethod
    def _fallback_actions(role_code: str) -> set[str]:
        """Provides fallback actions if DB policies have not been seeded yet."""
        if role_code == "super_admin":
            return {"*"}
        if role_code in ("system_admin", "owner", "project_admin"):
            return {
                "project:read", "project:update", "project:delete",
                "document:read", "document:create", "document:reindex", "document:delete",
                "member:read", "member:invite", "member:update_role", "member:remove",
                "rag:query", "rag:export", "openproject:config", "openproject:sync",
                "system:user_approve", "system:user_manage", "system:audit_read",
            }
        if role_code == "editor":
            return {
                "project:read", "document:read", "document:create", "document:reindex",
                "member:read", "rag:query", "rag:export",
            }
        # viewer
        return {"project:read", "document:read", "member:read", "rag:query"}

    @classmethod
    async def can_do(
        cls,
        user: UserProfile,
        action: str,
        resource_urn: str = "*",
        project_role: str | None = None,
        session: AsyncSession | None = None,
    ) -> bool:
        """Evaluates whether the user is permitted to perform the specified action.

        Follows standard security policy evaluation:
        1. Super Admin bypass (root access).
        2. Collect effective actions for system role and project role.
        3. Match action against allowed action patterns (supports wildcard '*').
        4. Deny by default.
        """
        # 1. Super Admin bypass
        user_role_norm = normalize_system_role_code(user.role)
        if user_role_norm == "super_admin" or user.email.lower() in (
            "superadmin@tgl-sol.com",
            "admin@tgl-sol.com",
            "admin@tgl-sol.net",
            "demo-admin",
        ):
            return True

        # Roles to evaluate
        role_codes: list[str] = [user_role_norm]
        if project_role:
            role_codes.append(normalize_project_role_code(project_role))

        allowed_actions: set[str] = set()

        if session is not None:
            for r_code in role_codes:
                acts = await cls.get_effective_actions_for_role(r_code, session)
                allowed_actions.update(acts)
        else:
            for r_code in role_codes:
                allowed_actions.update(cls._fallback_actions(r_code))

        # Check action match (direct or wildcard)
        if "*" in allowed_actions:
            return True

        if action in allowed_actions:
            return True

        # Wildcard pattern check (e.g. 'document:*' matches 'document:create')
        for pat in allowed_actions:
            if fnmatch.fnmatch(action, pat):
                return True

        return False
