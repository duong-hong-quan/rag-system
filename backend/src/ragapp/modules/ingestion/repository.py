import uuid

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ragapp.modules.ingestion.models import Document, DocumentVersion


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
        result = await self._session.execute(
            select(Document)
            .where(Document.project_id == project_id)
            .options(selectinload(Document.versions))
            .order_by(Document.created_at.desc())
        )
        return list(result.scalars().all())


    async def delete(self, document_id: uuid.UUID) -> bool:
        doc = await self.get(document_id)
        if doc is None:
            return False
        # Clean up any OpenProject sync records referencing this document
        await self._session.execute(
            text("DELETE FROM openproject_sync_records WHERE document_id = :doc_id"),
            {"doc_id": document_id},
        )
        await self._session.delete(doc)
        await self._session.flush()
        return True


class DocumentVersionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, version: DocumentVersion) -> DocumentVersion:
        self._session.add(version)
        await self._session.flush()
        return version

    async def get(self, version_id: uuid.UUID) -> DocumentVersion | None:
        return await self._session.get(DocumentVersion, version_id)

    async def delete(self, version_id: uuid.UUID) -> bool:
        version = await self.get(version_id)
        if version is None:
            return False
        # Clean up any OpenProject sync records referencing this specific version
        await self._session.execute(
            text("DELETE FROM openproject_sync_records WHERE latest_version_id = :version_id"),
            {"version_id": version_id},
        )
        await self._session.delete(version)
        await self._session.flush()
        return True

    async def get_by_document_and_hash(
        self, document_id: uuid.UUID, content_hash: str
    ) -> DocumentVersion | None:
        result = await self._session.execute(
            select(DocumentVersion).where(
                DocumentVersion.document_id == document_id,
                DocumentVersion.content_hash == content_hash,
            )
        )
        return result.scalar_one_or_none()

    async def next_version_number(self, document_id: uuid.UUID) -> int:
        result = await self._session.execute(
            select(func.max(DocumentVersion.version_number)).where(
                DocumentVersion.document_id == document_id
            )
        )
        current_max = result.scalar_one_or_none()
        return (current_max or 0) + 1

    async def list_by_document(self, document_id: uuid.UUID) -> list[DocumentVersion]:
        result = await self._session.execute(
            select(DocumentVersion)
            .where(DocumentVersion.document_id == document_id)
            .order_by(DocumentVersion.version_number.desc())
        )
        return list(result.scalars().all())
