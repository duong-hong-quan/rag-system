"""Repository for Users and Audit Logs."""

import uuid
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.auth.models import AuditLog, User, utcnow


class UserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        stmt = select(User).where(User.id == user_id)
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_email(self, email: str) -> User | None:
        stmt = select(User).where(func.lower(User.email) == email.strip().lower())
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_username(self, username: str) -> User | None:
        stmt = select(User).where(func.lower(User.username) == username.strip().lower())
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_username_or_email(self, identifier: str) -> User | None:
        id_clean = identifier.strip().lower()
        stmt = select(User).where(
            or_(
                func.lower(User.username) == id_clean,
                func.lower(User.email) == id_clean,
            )
        )
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_users(
        self,
        status: str | None = None,
        role: str | None = None,
        search: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[list[User], int]:
        stmt = select(User)
        count_stmt = select(func.count(User.id))

        if status and status != "all":
            stmt = stmt.where(User.approval_status == status)
            count_stmt = count_stmt.where(User.approval_status == status)

        if role and role != "all":
            stmt = stmt.where(User.system_role == role)
            count_stmt = count_stmt.where(User.system_role == role)

        if search and search.strip():
            s = f"%{search.strip().lower()}%"
            filter_expr = or_(
                func.lower(User.name).like(s),
                func.lower(User.email).like(s),
                func.lower(User.department).like(s),
            )
            stmt = stmt.where(filter_expr)
            count_stmt = count_stmt.where(filter_expr)

        stmt = stmt.order_by(
            User.approval_status == "pending",  # Pending users on top
            User.created_at.desc(),
        ).limit(limit).offset(offset)

        total_res = await self._session.execute(count_stmt)
        total = total_res.scalar() or 0

        users_res = await self._session.execute(stmt)
        users = list(users_res.scalars().all())

        return users, total

    async def count_by_status(self) -> dict[str, int]:
        stmt = select(User.approval_status, func.count(User.id)).group_by(User.approval_status)
        res = await self._session.execute(stmt)
        counts = {row[0]: row[1] for row in res.all()}
        return {
            "total": sum(counts.values()),
            "pending": counts.get("pending", 0),
            "approved": counts.get("approved", 0),
            "rejected": counts.get("rejected", 0),
            "suspended": counts.get("suspended", 0),
        }

    async def create(self, user: User) -> User:
        self._session.add(user)
        await self._session.flush()
        return user

    async def update(self, user: User) -> User:
        user.updated_at = utcnow()
        await self._session.flush()
        return user


class AuditLogRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(
        self,
        user_email: str,
        action: str,
        target_type: str,
        target_id: str | None = None,
        details: dict[str, Any] | None = None,
        ip_address: str | None = None,
    ) -> AuditLog:
        log = AuditLog(
            user_email=user_email,
            action=action,
            target_type=target_type,
            target_id=target_id,
            details=details or {},
            ip_address=ip_address,
        )
        self._session.add(log)
        await self._session.flush()
        return log

    async def list_recent(self, limit: int = 50, action: str | None = None) -> list[AuditLog]:
        stmt = select(AuditLog)
        if action and action != "all":
            stmt = stmt.where(AuditLog.action == action)
        stmt = stmt.order_by(AuditLog.created_at.desc()).limit(limit)
        res = await self._session.execute(stmt)
        return list(res.scalars().all())
