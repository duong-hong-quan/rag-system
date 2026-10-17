import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.identity_project.models import Project, ProjectMember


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

    async def list_by_ids(self, project_ids: list[uuid.UUID]) -> list[Project]:
        if not project_ids:
            return []
        result = await self._session.execute(
            select(Project).where(Project.id.in_(project_ids)).order_by(Project.created_at.desc())
        )
        return list(result.scalars().all())

    async def delete(self, project_id: uuid.UUID) -> bool:
        project = await self.get(project_id)
        if project is None:
            return False
        await self._session.delete(project)
        await self._session.flush()
        return True


class ProjectMemberRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_by_project(self, project_id: uuid.UUID) -> list[ProjectMember]:
        result = await self._session.execute(
            select(ProjectMember)
            .where(ProjectMember.project_id == project_id)
            .order_by(ProjectMember.created_at.asc())
        )
        return list(result.scalars().all())

    async def add(self, member: ProjectMember) -> ProjectMember:
        self._session.add(member)
        await self._session.flush()
        return member

    async def get(self, member_id: uuid.UUID) -> ProjectMember | None:
        return await self._session.get(ProjectMember, member_id)

    async def get_by_project_and_email(self, project_id: uuid.UUID, email: str) -> ProjectMember | None:
        from sqlalchemy import func

        result = await self._session.execute(
            select(ProjectMember).where(
                ProjectMember.project_id == project_id,
                func.lower(ProjectMember.email) == email.strip().lower(),
            )
        )
        return result.scalar_one_or_none()

    async def list_project_ids_for_email(self, email: str) -> list[uuid.UUID]:
        from sqlalchemy import func

        result = await self._session.execute(
            select(ProjectMember.project_id).where(
                func.lower(ProjectMember.email) == email.strip().lower(),
                ProjectMember.status == "active",
            )
        )
        return list(result.scalars().all())

    async def delete(self, member_id: uuid.UUID) -> bool:
        member = await self.get(member_id)
        if member is None:
            return False
        await self._session.delete(member)
        await self._session.flush()
        return True


