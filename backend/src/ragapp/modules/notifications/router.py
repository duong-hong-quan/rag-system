"""Notification API router for fetching and managing user notifications."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, status

from ragapp.api.deps import Caller, DbSession
from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.auth.security import require_super_admin
from ragapp.modules.notifications.models import Notification
from ragapp.modules.notifications.repository import NotificationRepository
from ragapp.modules.notifications.schemas import (
    NotificationCreateRequest,
    NotificationListResponse,
    NotificationOut,
)

router = APIRouter(prefix="/notifications", tags=["notifications"])


def _to_notification_out(n: Notification) -> NotificationOut:
    return NotificationOut(
        id=str(n.id),
        user_email=n.user_email,
        project_id=str(n.project_id) if n.project_id else None,
        title=n.title,
        message=n.message,
        type=n.type,
        link=n.link,
        is_read=n.is_read,
        created_at=n.created_at,
    )


@router.get("", response_model=NotificationListResponse)
async def list_notifications(
    caller: Caller, session: DbSession, limit: int = 30
) -> NotificationListResponse:
    repo = NotificationRepository(session)
    email = caller.email or (caller.user_id if "@" in caller.user_id else None)
    items = await repo.list_for_user(email, limit=limit)
    unread = await repo.count_unread(email)
    return NotificationListResponse(
        items=[_to_notification_out(item) for item in items],
        unread_count=unread,
    )


@router.patch("/{notification_id}/read", response_model=dict)
async def mark_notification_read(
    notification_id: uuid.UUID, caller: Caller, session: DbSession
) -> dict:
    repo = NotificationRepository(session)
    email = caller.email or (caller.user_id if "@" in caller.user_id else None)
    updated = await repo.mark_as_read(notification_id, user_email=email)
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Thông báo không tồn tại",
        )
    await session.commit()
    return {"success": True, "id": str(notification_id)}


@router.post("/read-all", response_model=dict)
async def mark_all_notifications_read(
    caller: Caller, session: DbSession
) -> dict:
    repo = NotificationRepository(session)
    email = caller.email or (caller.user_id if "@" in caller.user_id else None)
    count = await repo.mark_all_read(email)
    await session.commit()
    return {"success": True, "marked_count": count}


@router.post("", response_model=NotificationOut, status_code=201)
async def create_notification(
    request: NotificationCreateRequest,
    session: DbSession,
    current_user: UserProfile = Depends(require_super_admin),
) -> NotificationOut:
    repo = NotificationRepository(session)
    notif = Notification(
        title=request.title,
        message=request.message,
        type=request.type,
        user_email=request.user_email,
        project_id=request.project_id,
        link=request.link,
    )
    saved = await repo.add(notif)
    await session.commit()
    return _to_notification_out(saved)
