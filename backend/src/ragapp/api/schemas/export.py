from typing import Literal

from pydantic import BaseModel

from ragapp.api.schemas.query import CitationOut


class ExportRequest(BaseModel):
    query: str
    answer: str
    citations: list[CitationOut]
    format: Literal["markdown", "json"] = "markdown"


class ExportResponse(BaseModel):
    content: str
    format: str
