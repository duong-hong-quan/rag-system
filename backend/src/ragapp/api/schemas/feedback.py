from typing import Literal

from pydantic import BaseModel


class FeedbackRequest(BaseModel):
    query_id: str
    verdict: Literal["accept", "reject"]
    comment: str | None = None


class FeedbackResponse(BaseModel):
    id: str
    query_id: str
    verdict: str
