from datetime import datetime

from pydantic import BaseModel

from ragapp.modules.query_pipeline.schemas import CitationOut


class CreateConversationRequest(BaseModel):
    title: str | None = None
    project_id: str | None = None


class ChatMessageOut(BaseModel):
    id: str
    conversation_id: str
    role: str
    content: str
    citations: list[CitationOut] | None = None
    abstained: bool | None = None
    confidence: float | None = None
    stage_timings_ms: dict[str, float] | None = None
    created_at: datetime


class ConversationOut(BaseModel):
    id: str
    title: str
    user_id: str
    project_id: str | None = None
    created_at: datetime
    updated_at: datetime


class ConversationDetailOut(ConversationOut):
    messages: list[ChatMessageOut]
