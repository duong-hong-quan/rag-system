import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ragapp.persistence.models.document import Document


class DocumentRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, document: Document) -> Document:
        self._session.add(document)
        await self._session.flush()
        return document

    async def get(self, document_id: uuid.UUID) -> Document | None:
        return await self._session.get(Document, document_id)

    async def get_with_versions(self, document_id: uuid.UUID) -> Document | None:
        result = await self._session.execute(
            select(Document)
            .where(Document.id == document_id)
            .options(selectinload(Document.versions))
        )
        return result.scalar_one_or_none()

    async def list_by_project(self, project_id: uuid.UUID) -> list[Document]:
        """Every logical document in a project, versions eager-loaded (ascending
        by version_number per the model's relationship ordering) so callers can
        read the latest version without a second query — the data source for
        the "document history" list view."""
        result = await self._session.execute(
            select(Document)
            .where(Document.project_id == project_id)
            .options(selectinload(Document.versions))
            .order_by(Document.created_at.desc())
        )
        return list(result.scalars().all())
