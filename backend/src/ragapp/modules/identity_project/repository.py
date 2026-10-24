import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.identity_project.models import AccessTag, Project, ProjectMember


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


class AccessTagRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_for_project(self, project_id: uuid.UUID) -> list[AccessTag]:
        result = await self._session.execute(
            select(AccessTag)
            .where(
                (AccessTag.project_id == project_id) | (AccessTag.project_id.is_(None))
            )
            .order_by(AccessTag.created_at.asc())
        )
        tags = list(result.scalars().all())
        if not tags:
            # Fallback/seed in-memory or unseeded db
            tags = await self.ensure_default_tags()
        return tags

    async def ensure_default_tags(self) -> list[AccessTag]:
        default_defs = [
            ("public", "Tài liệu và thông tin công khai toàn hệ thống. Mọi thành viên trong và ngoài dự án đều có quyền tra cứu.", "success"),
            ("internal", "Tài liệu nội bộ dự án. Dành cho nhân sự trong dự án phục vụ tác vụ nghiệp vụ và hỗ trợ khách hàng.", "primary"),
            ("confidential", "Bảo mật cao độ. Chứa dữ liệu hợp đồng, chính sách nhạy cảm; chỉ tài khoản có thẻ bảo mật mới có quyền đọc.", "error"),
            ("Public-General", "Thẻ quyền thông tin chung, chính sách công ty và tài liệu hướng dẫn sử dụng sản phẩm đại trà.", "success"),
            ("CS-Frontline", "Tài liệu nghiệp vụ chuyên trách cho đội ngũ Chăm sóc khách hàng và tiếp nhận xử lý khiếu nại.", "primary"),
            ("Billing-Tier2", "Dữ liệu hóa đơn, đối soát giao dịch và phê duyệt hoàn tiền cấp độ 2 thuộc phòng Tài chính - Kế toán.", "warning"),
            ("Tech-Support", "Tài liệu kiến trúc hệ thống, API logs, cấu hình hạ tầng và tài liệu hướng dẫn khắc phục sự cố kỹ thuật.", "info"),
            ("Confidential-Legal", "Hồ sơ pháp lý, điều khoản bảo mật khách hàng doanh nghiệp và các thỏa thuận không tiết lộ (NDA).", "error"),
        ]
        created = []
        for name, desc, color in default_defs:
            existing = await self.get_by_project_and_name(None, name)
            if not existing:
                tag = AccessTag(
                    project_id=None,
                    name=name,
                    description=desc,
                    color=color,
                )
                self._session.add(tag)
                created.append(tag)
        if created:
            await self._session.flush()
        res = await self._session.execute(select(AccessTag).order_by(AccessTag.created_at.asc()))
        return list(res.scalars().all())

    async def get_by_project_and_name(self, project_id: uuid.UUID | None, name: str) -> AccessTag | None:
        from sqlalchemy import func

        stmt = select(AccessTag).where(
            func.lower(AccessTag.name) == name.strip().lower(),
            (AccessTag.project_id == project_id) if project_id else AccessTag.project_id.is_(None),
        )
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()

    async def get(self, tag_id: uuid.UUID) -> AccessTag | None:
        return await self._session.get(AccessTag, tag_id)

    async def add(self, tag: AccessTag) -> AccessTag:
        self._session.add(tag)
        await self._session.flush()
        return tag

    async def delete(self, tag_id: uuid.UUID) -> bool:
        tag = await self.get(tag_id)
        if tag is None:
            return False
        await self._session.delete(tag)
        await self._session.flush()
        return True



