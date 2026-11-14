from pydantic import BaseModel, Field

from ragapp.modules.citations.schemas import CitationOut

__all__ = ["CitationOut", "QueryRequest", "QueryResponse"]


class QueryRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    conversation_id: str | None = None
    project_id: str | None = None


class QueryResponse(BaseModel):
    query_id: str
    conversation_id: str | None = None
    answer: str
    citations: list[CitationOut]
    abstained: bool
    confidence: float
    cache_hit: bool = False
    stage_timings_ms: dict[str, float]
