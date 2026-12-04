"""Notification repository for CRUD operations and unread metrics."""

import uuid
from collections.abc import Sequence

from sqlalchemy import desc, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.notifications.models import Notification


class NotificationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, notification: Notification) -> Notification:
        self._session.add(notification)
        await self._session.flush()
        return notification

    async def list_for_user(
        self, user_email: str | None = None, limit: int = 30
    ) -> Sequence[Notification]:
        """Fetch notifications targeted to this user or global notifications (user_email is NULL)."""
        stmt = select(Notification)
        if user_email:
            stmt = stmt.where(or_(Notification.user_email == user_email, Notification.user_email.is_(None)))
        stmt = stmt.order_by(desc(Notification.created_at)).limit(limit)
        result = await self._session.execute(stmt)
        return result.scalars().all()

    async def count_unread(self, user_email: str | None = None) -> int:
        stmt = select(func.count(Notification.id)).where(Notification.is_read.is_(False))
        if user_email:
            stmt = stmt.where(or_(Notification.user_email == user_email, Notification.user_email.is_(None)))
        result = await self._session.execute(stmt)
        return result.scalar_one() or 0

    async def mark_as_read(
        self, notification_id: uuid.UUID, user_email: str | None = None
    ) -> bool:
        """Mark one notification read; with `user_email`, only that user's or a global one."""
        stmt = update(Notification).where(Notification.id == notification_id)
        if user_email:
            stmt = stmt.where(
                or_(Notification.user_email == user_email, Notification.user_email.is_(None))
            )
        stmt = stmt.values(is_read=True)
        result = await self._session.execute(stmt)
        return result.rowcount > 0

    async def mark_all_read(self, user_email: str | None = None) -> int:
        stmt = update(Notification).where(Notification.is_read.is_(False))
        if user_email:
            stmt = stmt.where(or_(Notification.user_email == user_email, Notification.user_email.is_(None)))
        stmt = stmt.values(is_read=True)
        result = await self._session.execute(stmt)
        return result.rowcount


async def send_notification(
    session: AsyncSession,
    title: str,
    message: str,
    type: str = "info",
    user_email: str | None = None,
    project_id: uuid.UUID | None = None,
    link: str | None = None,
) -> Notification:
    """Helper to asynchronously create a notification within an active session."""
    repo = NotificationRepository(session)
    notif = Notification(
        title=title,
        message=message,
        type=type,
        user_email=user_email,
        project_id=project_id,
        link=link,
    )
    return await repo.add(notif)
