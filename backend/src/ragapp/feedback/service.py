from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.persistence.models.feedback import Feedback
from ragapp.persistence.repositories.feedback_repo import FeedbackRepository


class FeedbackService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = FeedbackRepository(session)

    async def submit(self, query_id: str, verdict: str, comment: str | None) -> Feedback:
        feedback = await self._repo.add(
            Feedback(query_id=query_id, verdict=verdict, comment=comment)
        )
        await self._session.commit()
        return feedback
