import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.persistence.models.document_version import DocumentVersion


class DocumentVersionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, version: DocumentVersion) -> DocumentVersion:
        self._session.add(version)
        await self._session.flush()
        return version

    async def get(self, version_id: uuid.UUID) -> DocumentVersion | None:
        return await self._session.get(DocumentVersion, version_id)

    async def get_by_document_and_hash(
        self, document_id: uuid.UUID, content_hash: str
    ) -> DocumentVersion | None:
        """Idempotency check: re-uploading identical content to the same
        document is a no-op rather than a pointless new version."""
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
