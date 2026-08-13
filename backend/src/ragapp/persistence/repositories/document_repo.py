from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.persistence.models.document import Document


class DocumentRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_content_hash(self, content_hash: str) -> Document | None:
        result = await self._session.execute(
            select(Document).where(Document.content_hash == content_hash)
        )
        return result.scalar_one_or_none()

    async def add(self, document: Document) -> Document:
        self._session.add(document)
        await self._session.flush()
        return document
