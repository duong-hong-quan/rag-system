import uuid

from fastapi import APIRouter, HTTPException, status

from ragapp.api.deps import Caller, DbSession
from ragapp.modules.conversations.repository import ConversationRepository
from ragapp.modules.conversations.schemas import (
    ChatMessageOut,
    ConversationDetailOut,
    ConversationOut,
    CreateConversationRequest,
)
from ragapp.modules.query_pipeline.schemas import CitationOut

router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.get("", response_model=list[ConversationOut])
async def list_conversations(
    caller: Caller, session: DbSession, project_id: str | None = None
) -> list[ConversationOut]:
    repo = ConversationRepository(session)
    p_uuid = None
    if project_id:
        try:
            p_uuid = uuid.UUID(project_id)
        except ValueError:
            p_uuid = None

    allowed_ids: list[str] = []
    if caller.email:
        allowed_ids.append(caller.email)
    if caller.user_id in SIMULATION_USERS:
        allowed_ids.extend(list(SIMULATION_USERS))

    is_admin = (
        caller.role == "Admin"
        or caller.user_id in ("admin", "demo-admin", "admin@tgl-sol.com", "admin@tgl-sol.net")
    )

    conversations = await repo.list_by_user(
        caller.user_id,
        project_id=p_uuid,
        allowed_user_ids=allowed_ids,
        is_admin=is_admin,
    )
    return [
        ConversationOut(
            id=str(c.id),
            title=c.title,
            user_id=c.user_id,
            project_id=str(c.project_id) if c.project_id else None,
            created_at=c.created_at,
            updated_at=c.updated_at,
        )
        for c in conversations
    ]


@router.post("", response_model=ConversationOut, status_code=status.HTTP_201_CREATED)
async def create_conversation(
    request: CreateConversationRequest, caller: Caller, session: DbSession
) -> ConversationOut:
    repo = ConversationRepository(session)
    title = request.title or "Cuộc trò chuyện mới"
    p_uuid = None
    if request.project_id:
        try:
            p_uuid = uuid.UUID(request.project_id)
        except ValueError:
            p_uuid = None

    c = await repo.create(title=title, user_id=caller.user_id, project_id=p_uuid)
    await session.commit()
    return ConversationOut(
        id=str(c.id),
        title=c.title,
        user_id=c.user_id,
        project_id=str(c.project_id) if c.project_id else None,
        created_at=c.created_at,
        updated_at=c.updated_at,
    )


SIMULATION_USERS = {"demo-user", "demo-admin", "admin", "u1", "u2", "u3", "u4"}


@router.get("/{conversation_id}", response_model=ConversationDetailOut)
async def get_conversation(
    conversation_id: uuid.UUID, caller: Caller, session: DbSession
) -> ConversationDetailOut:
    repo = ConversationRepository(session)
    c = await repo.get(conversation_id)
    if not c:
        raise HTTPException(status_code=404, detail="Conversation not found")

    is_owner = c.user_id == caller.user_id
    is_admin = caller.user_id in ("admin", "demo-admin")
    is_sim_match = caller.user_id in SIMULATION_USERS and c.user_id in SIMULATION_USERS

    if not is_owner and not is_admin and not is_sim_match:
        raise HTTPException(status_code=404, detail="Conversation not found")

    messages_out = []
    for m in c.messages:
        citations_out = None
        if m.citations:
            citations_out = [CitationOut(**cit) for cit in m.citations]
        messages_out.append(
            ChatMessageOut(
                id=str(m.id),
                conversation_id=str(m.conversation_id),
                role=m.role,
                content=m.content,
                citations=citations_out,
                abstained=m.abstained,
                confidence=m.confidence,
                stage_timings_ms=m.stage_timings_ms,
                created_at=m.created_at,
            )
        )

    return ConversationDetailOut(
        id=str(c.id),
        title=c.title,
        user_id=c.user_id,
        created_at=c.created_at,
        updated_at=c.updated_at,
        messages=messages_out,
    )


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: uuid.UUID, caller: Caller, session: DbSession
) -> None:
    repo = ConversationRepository(session)
    c = await repo.get(conversation_id)
    if not c:
        raise HTTPException(status_code=404, detail="Conversation not found")

    is_owner = c.user_id == caller.user_id
    is_admin = caller.user_id in ("admin", "demo-admin")
    is_sim_match = caller.user_id in SIMULATION_USERS and c.user_id in SIMULATION_USERS

    if not is_owner and not is_admin and not is_sim_match:
        raise HTTPException(status_code=404, detail="Conversation not found")

    await repo.delete(conversation_id)
    await session.commit()
