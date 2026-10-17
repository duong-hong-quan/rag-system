"""Repository for dynamic security roles, actions, policies, and PBAC evaluation."""

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.auth.models import (
    SecurityAction,
    SecurityPolicy,
    SecurityRole,
    SecurityRolePolicy,
)


class SecurityRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_roles(self, scope: str | None = None) -> list[SecurityRole]:
        """Lists all roles, optionally filtered by scope ('system' or 'project')."""
        query = select(SecurityRole).order_by(SecurityRole.created_at.asc())
        if scope:
            query = query.where(SecurityRole.scope == scope)
        result = await self.session.execute(query)
        return list(result.scalars().all())

    async def get_role_by_code(self, code: str) -> SecurityRole | None:
        result = await self.session.execute(
            select(SecurityRole).where(SecurityRole.code == code)
        )
        return result.scalars().first()

    async def list_actions(self) -> list[SecurityAction]:
        """Lists all available security actions ordered by category and code."""
        result = await self.session.execute(
            select(SecurityAction).order_by(
                SecurityAction.category.asc(), SecurityAction.code.asc()
            )
        )
        return list(result.scalars().all())

    async def get_matrix(self) -> dict[str, Any]:
        """Returns roles, actions, and the allowed action codes mapped by role code."""
        roles = await self.list_roles()
        actions = await self.list_actions()

        # Query all role-policy links with their policies
        stmt = (
            select(SecurityRole.code, SecurityPolicy.actions)
            .join(SecurityRolePolicy, SecurityRole.id == SecurityRolePolicy.role_id)
            .join(SecurityPolicy, SecurityRolePolicy.policy_id == SecurityPolicy.id)
            .where(SecurityPolicy.effect == "ALLOW")
        )
        res = await self.session.execute(stmt)

        matrix: dict[str, set[str]] = {r.code: set() for r in roles}
        for role_code, policy_actions in res.all():
            if role_code in matrix and isinstance(policy_actions, list):
                matrix[role_code].update(policy_actions)

        # Convert sets to sorted lists for JSON serialization
        matrix_out = {k: sorted(list(v)) for k, v in matrix.items()}

        return {
            "roles": [
                {
                    "id": str(r.id),
                    "code": r.code,
                    "name": r.name,
                    "scope": r.scope,
                    "is_system_reserved": r.is_system_reserved,
                    "description": r.description,
                }
                for r in roles
            ],
            "actions": [
                {
                    "code": a.code,
                    "category": a.category,
                    "name": a.name,
                    "description": a.description,
                }
                for a in actions
            ],
            "matrix": matrix_out,
        }

    async def update_matrix(
        self, matrix: dict[str, list[str]], updated_by: str | None = None
    ) -> dict[str, Any]:
        """Updates permissions (allowed action codes) for the specified roles."""
        roles = await self.list_roles()
        role_map = {r.code: r for r in roles}

        for role_code, action_codes in matrix.items():
            role = role_map.get(role_code)
            if not role:
                continue

            policy_name = f"policy_{role_code}_default"
            # Find existing policy
            pol_stmt = select(SecurityPolicy).where(SecurityPolicy.name == policy_name)
            pol_res = await self.session.execute(pol_stmt)
            policy = pol_res.scalars().first()

            if policy:
                policy.actions = sorted(list(set(action_codes)))
            else:
                policy = SecurityPolicy(
                    id=uuid.uuid4(),
                    name=policy_name,
                    description=f"Chính sách mặc định cho vai trò {role.name}",
                    effect="ALLOW",
                    actions=sorted(list(set(action_codes))),
                    resources=["*"],
                )
                self.session.add(policy)
                await self.session.flush()

                # Ensure link in security_role_policies
                link = SecurityRolePolicy(role_id=role.id, policy_id=policy.id)
                self.session.add(link)

        await self.session.commit()
        return await self.get_matrix()

    async def get_effective_actions_for_role(self, role_code: str) -> set[str]:
        """Retrieves all allowed action codes for a given role code."""
        stmt = (
            select(SecurityPolicy.actions)
            .join(SecurityRolePolicy, SecurityPolicy.id == SecurityRolePolicy.policy_id)
            .join(SecurityRole, SecurityRolePolicy.role_id == SecurityRole.id)
            .where(SecurityRole.code == role_code, SecurityPolicy.effect == "ALLOW")
        )
        res = await self.session.execute(stmt)
        actions: set[str] = set()
        for (action_list,) in res.all():
            if isinstance(action_list, list):
                actions.update(action_list)
        return actions
