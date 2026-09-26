import uuid
from unittest.mock import AsyncMock

import pytest

from ragapp.modules.notifications.models import Notification
from ragapp.modules.notifications.repository import NotificationRepository, send_notification


@pytest.mark.asyncio
async def test_notification_repository_add_and_count():
    mock_session = AsyncMock()
    repo = NotificationRepository(mock_session)

    notif = Notification(
        id=uuid.uuid4(),
        title="Test Notification",
        message="This is a test notification message",
        type="info",
        user_email="user@tgl-sol.com",
    )

    await repo.add(notif)
    mock_session.add.assert_called_once_with(notif)
    mock_session.flush.assert_called_once()


@pytest.mark.asyncio
async def test_send_notification_helper():
    mock_session = AsyncMock()
    notif = await send_notification(
        session=mock_session,
        title="Indexing complete",
        message="Docs indexed successfully",
        type="success",
        user_email="alex@tgl-sol.com",
    )
    assert notif.title == "Indexing complete"
    assert notif.type == "success"
    mock_session.add.assert_called_once()
