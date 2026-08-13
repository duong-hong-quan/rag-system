from fastapi import APIRouter

from ragapp.api.deps import DbSession
from ragapp.api.schemas.feedback import FeedbackRequest, FeedbackResponse
from ragapp.feedback.service import FeedbackService

router = APIRouter(prefix="/feedback", tags=["feedback"])


@router.post("", response_model=FeedbackResponse)
async def submit_feedback(request: FeedbackRequest, session: DbSession) -> FeedbackResponse:
    service = FeedbackService(session)
    feedback = await service.submit(request.query_id, request.verdict, request.comment)
    return FeedbackResponse(
        id=str(feedback.id), query_id=feedback.query_id, verdict=feedback.verdict
    )
