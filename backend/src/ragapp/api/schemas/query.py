"""Pydantic = OpenAPI source of truth. `CitationOut` here is the schema the
frontend TS types and the eval harness's citation-support scoring must both
derive from (plan §4, "Shared Citation schema")."""

from pydantic import BaseModel, Field


class QueryRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    conversation_id: str | None = None
    project_id: str | None = None


class CitationOut(BaseModel):
    marker_index: int
    passage_id: str
    document_id: str
    snippet: str
    access_tag: str
    document_title: str | None = None
    file_name: str | None = None
    page_number: int | None = None
    sheet_name: str | None = None
    score: float | None = None



class QueryResponse(BaseModel):
    query_id: str
    conversation_id: str | None = None
    answer: str
    citations: list[CitationOut]
    abstained: bool
    confidence: float
    stage_timings_ms: dict[str, float]
