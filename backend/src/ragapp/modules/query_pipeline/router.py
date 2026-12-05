import asyncio
import json
import logging
import uuid
from collections.abc import AsyncIterator

from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import StreamingResponse

from ragapp.api.deps import Caller, DbSession, QueryPipelineDep
from ragapp.core.db import session_scope
from ragapp.core.security import may_query_all_projects, verify_project_access
from ragapp.modules.conversations.access import can_access_conversation
from ragapp.modules.conversations.repository import ConversationRepository
from ragapp.modules.query_pipeline.schemas import CitationOut, QueryRequest, QueryResponse
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.telemetry.metrics import record_query_timings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/query", tags=["query"])


async def _resolve_conversation_and_history(
    request: QueryRequest, caller: Caller, repo: ConversationRepository
):
    conv = None
    conv_uuid = None
    if request.conversation_id:
        try:
            conv_uuid = uuid.UUID(request.conversation_id)
            conv = await repo.get(conv_uuid)
        except ValueError:
            conv_uuid = None

    project_uuid = None
    if request.project_id:
        try:
            project_uuid = uuid.UUID(request.project_id)
        except ValueError:
            project_uuid = None

    # Authorise before anything is read from or written to the conversation.
    if conv and not can_access_conversation(conv, caller):
        raise HTTPException(status_code=404, detail="Conversation not found")

    effective_project_id = project_uuid or (conv.project_id if conv else None)
    if effective_project_id:
        effective_tags = await verify_project_access(effective_project_id, caller, repo._session)
    elif may_query_all_projects(caller):
        effective_tags = caller.access_tags
    else:
        raise HTTPException(status_code=400, detail="Vui lòng chọn dự án trước khi đặt câu hỏi")

    history: list[dict[str, str]] = []
    if conv and conv.messages:
        history = [
            {"role": m.role, "content": m.content}
            for m in conv.messages
            if m.role in ("user", "assistant") and m.content
        ]

    if not conv:
        title = request.query.strip()
        if len(title) > 40:
            title = title[:40] + "..."
        conv = await repo.create(
            title=title, user_id=caller.user_id, conversation_id=conv_uuid, project_id=project_uuid
        )
    elif project_uuid and conv.project_id != project_uuid:
        conv.project_id = project_uuid

    # Save user prompt and commit immediately
    await repo.add_message(conversation_id=conv.id, role="user", content=request.query)
    await repo._session.commit()

    access_filter = AccessFilter.from_tags(effective_tags, project_id=effective_project_id)
    return conv, history, access_filter


@router.post("", response_model=QueryResponse)
async def run_query(
    request: QueryRequest,
    response: Response,
    caller: Caller,
    session: DbSession,
    pipeline: QueryPipelineDep,
) -> QueryResponse:
    repo = ConversationRepository(session)
    conv, history, access_filter = await _resolve_conversation_and_history(request, caller, repo)

    result = await pipeline.run(request.query, access_filter, conversation_history=history)
    record_query_timings(result.stage_timings_ms)
    response.headers["X-RAG-Cache"] = "HIT" if result.cache_hit else "MISS"

    citations_list = [c.model_dump(mode="json") for c in result.citations]

    # Save assistant response
    msg = await repo.add_message(
        conversation_id=conv.id,
        role="assistant",
        content=result.answer,
        citations=citations_list,
        abstained=result.abstained,
        confidence=result.confidence,
        stage_timings_ms=result.stage_timings_ms,
    )

    await session.commit()

    return QueryResponse(
        query_id=str(msg.id),
        conversation_id=str(conv.id),
        answer=result.answer,
        citations=[CitationOut(**c) for c in citations_list],
        abstained=result.abstained,
        confidence=result.confidence,
        cache_hit=result.cache_hit,
        stage_timings_ms=result.stage_timings_ms,
    )


@router.post("/stream")
async def run_query_stream(
    request: QueryRequest, caller: Caller, session: DbSession, pipeline: QueryPipelineDep
):
    """Server-Sent Events endpoint streaming pipeline progress, answer tokens, and citations."""
    repo = ConversationRepository(session)
    conv, history, access_filter = await _resolve_conversation_and_history(request, caller, repo)
    is_cache_hit = pipeline.has_cached_result(request.query, access_filter, history)

    async def event_generator() -> AsyncIterator[str]:
        final_answer = ""
        final_citations = []
        final_abstained = False
        final_confidence = 0.0
        final_cache_hit = False
        final_stage_timings = {}

        try:
            async for event in pipeline.run_stream(
                request.query, access_filter, conversation_history=history
            ):
                if event.get("type") == "done":
                    final_answer = event["answer"]
                    final_citations = [c.model_dump(mode="json") for c in event["citations"]]
                    final_abstained = event["abstained"]
                    final_confidence = event["confidence"]
                    final_cache_hit = bool(event.get("cache_hit", False))
                    final_stage_timings = event["stage_timings_ms"]
                    record_query_timings(final_stage_timings)

                    # Save assistant response to DB using dedicated session_scope to avoid closed-session error
                    msg_id = ""
                    try:
                        async with session_scope() as stream_session:
                            stream_repo = ConversationRepository(stream_session)
                            msg = await stream_repo.add_message(
                                conversation_id=conv.id,
                                role="assistant",
                                content=final_answer,
                                citations=final_citations,
                                abstained=final_abstained,
                                confidence=final_confidence,
                                stage_timings_ms=final_stage_timings,
                            )
                            await stream_session.commit()
                            msg_id = str(msg.id)
                    except Exception:
                        # Fallback to current session if mocked or outside standard lifecycle
                        try:
                            msg = await repo.add_message(
                                conversation_id=conv.id,
                                role="assistant",
                                content=final_answer,
                                citations=final_citations,
                                abstained=final_abstained,
                                confidence=final_confidence,
                                stage_timings_ms=final_stage_timings,
                            )
                            await session.commit()
                            msg_id = str(msg.id)
                        except Exception:
                            logger.warning("Could not store the streamed assistant message", exc_info=True)

                    done_payload = {
                        "type": "done",
                        "query_id": msg_id,
                        "conversation_id": str(conv.id),
                        "answer": final_answer,
                        "citations": final_citations,
                        "abstained": final_abstained,
                        "confidence": final_confidence,
                        "cache_hit": final_cache_hit,
                        "stage_timings_ms": final_stage_timings,
                    }
                    yield f"data: {json.dumps(done_payload, ensure_ascii=False)}\n\n"
                else:
                    yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        except asyncio.CancelledError:
            # Client disconnected or aborted SSE stream cleanly via AbortController.
            return

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
            "X-RAG-Cache": "HIT" if is_cache_hit else "MISS",
        },
    )

