import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.identity_project.models import Project


class ProjectRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, project: Project) -> Project:
        self._session.add(project)
        await self._session.flush()
        return project

    async def get(self, project_id: uuid.UUID) -> Project | None:
        return await self._session.get(Project, project_id)

    async def get_by_name(self, name: str) -> Project | None:
        result = await self._session.execute(select(Project).where(Project.name == name))
        return result.scalar_one_or_none()

    async def list_all(self) -> list[Project]:
        result = await self._session.execute(select(Project).order_by(Project.created_at.desc()))
        return list(result.scalars().all())
