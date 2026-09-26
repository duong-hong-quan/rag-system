import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ragapp.modules.conversations.models import ChatMessage, Conversation


class ConversationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(
        self,
        title: str,
        user_id: str,
        conversation_id: uuid.UUID | None = None,
        project_id: uuid.UUID | None = None,
    ) -> Conversation:
        now = datetime.now(UTC)
        conversation = Conversation(
            id=conversation_id or uuid.uuid4(),
            title=title,
            user_id=user_id,
            project_id=project_id,
            created_at=now,
            updated_at=now,
        )
        self._session.add(conversation)
        await self._session.flush()
        return conversation

    async def get(self, conversation_id: uuid.UUID) -> Conversation | None:
        stmt = (
            select(Conversation)
            .where(Conversation.id == conversation_id)
            .options(selectinload(Conversation.messages))
        )
        result = await self._session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_by_user(
        self,
        user_id: str,
        project_id: uuid.UUID | None = None,
        allowed_user_ids: list[str] | None = None,
        is_admin: bool = False,
    ) -> list[Conversation]:
        stmt = select(Conversation)
        if not is_admin:
            ids = set()
            if user_id:
                ids.add(user_id)
            if allowed_user_ids:
                ids.update(allowed_user_ids)
            if ids:
                stmt = stmt.where(Conversation.user_id.in_(list(ids)))
        if project_id is not None:
            stmt = stmt.where(Conversation.project_id == project_id)
        stmt = stmt.order_by(Conversation.updated_at.desc())
        result = await self._session.execute(stmt)
        return list(result.scalars().all())

    async def delete(self, conversation_id: uuid.UUID) -> bool:
        stmt = delete(Conversation).where(Conversation.id == conversation_id)
        result = await self._session.execute(stmt)
        await self._session.flush()
        return result.rowcount > 0

    async def add_message(
        self,
        conversation_id: uuid.UUID,
        role: str,
        content: str,
        citations: list[dict[str, Any]] | None = None,
        abstained: bool | None = None,
        confidence: float | None = None,
        stage_timings_ms: dict[str, float] | None = None,
    ) -> ChatMessage:
        now = datetime.now(UTC)
        message = ChatMessage(
            id=uuid.uuid4(),
            conversation_id=conversation_id,
            role=role,
            content=content,
            citations=citations,
            abstained=abstained,
            confidence=confidence,
            stage_timings_ms=stage_timings_ms,
            created_at=now,
        )
        self._session.add(message)
        await self._session.flush()
        return message
