import uuid

from fastapi import APIRouter

from ragapp.api.deps import Caller, QueryPipelineDep
from ragapp.api.schemas.query import CitationOut, QueryRequest, QueryResponse
from ragapp.retrieval.access_filter import AccessFilter
from ragapp.telemetry.metrics import record_query_timings

router = APIRouter(prefix="/query", tags=["query"])


@router.post("", response_model=QueryResponse)
async def run_query(
    request: QueryRequest, caller: Caller, pipeline: QueryPipelineDep
) -> QueryResponse:
    access_filter = AccessFilter.from_tags(caller.access_tags)
    result = await pipeline.run(request.query, access_filter)
    record_query_timings(result.stage_timings_ms)
    return QueryResponse(
        query_id=str(uuid.uuid4()),
        answer=result.answer,
        citations=[CitationOut(**c.__dict__) for c in result.citations],
        abstained=result.abstained,
        confidence=result.confidence,
        stage_timings_ms=result.stage_timings_ms,
    )
