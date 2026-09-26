"""Schemas for system notifications."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_email: str | None = None
    project_id: str | None = None
    title: str
    message: str
    type: str  # "info", "success", "warning", "error"
    link: str | None = None
    is_read: bool
    created_at: datetime


class NotificationListResponse(BaseModel):
    items: list[NotificationOut]
    unread_count: int


class NotificationCreateRequest(BaseModel):
    user_email: str | None = None
    project_id: uuid.UUID | None = None
    title: str
    message: str
    type: str = "info"
    link: str | None = None
