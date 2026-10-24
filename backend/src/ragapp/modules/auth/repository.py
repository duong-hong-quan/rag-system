"""Repository for Users and Audit Logs."""

import uuid
from typing import Any

from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.core.config import get_settings
from ragapp.modules.auth.models import AuditLog, RefreshToken, SystemSetting, User, utcnow


class UserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        stmt = select(User).where(User.id == user_id)
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_email(self, email: str) -> User | None:
        stmt = select(User).where(func.lower(User.email) == email.strip().lower())
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_username(self, username: str) -> User | None:
        stmt = select(User).where(func.lower(User.username) == username.strip().lower())
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_username_or_email(self, identifier: str) -> User | None:
        id_clean = identifier.strip().lower()
        stmt = select(User).where(
            or_(
                func.lower(User.username) == id_clean,
                func.lower(User.email) == id_clean,
            )
        )
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()

    async def sync_from_project_members(self) -> int:
        """Synchronizes distinct members from project_members into the system users table.
        Ensures that any user added to a project (or synced from OpenProject) who can
        access the system is visible and manageable in the Super Admin console.
        """
        from ragapp.modules.identity_project.models import ProjectMember

        stmt = select(
            ProjectMember.email,
            ProjectMember.name,
            ProjectMember.department,
            ProjectMember.role,
        ).where(ProjectMember.email.isnot(None), ProjectMember.email != "")
        res = await self._session.execute(stmt)
        members = res.all()

        added_count = 0
        for email, name, dept, role in members:
            clean_email = email.strip().lower()
            if not clean_email or "@" not in clean_email:
                continue

            existing_user = await self.get_by_email(clean_email)
            if not existing_user:
                domain = clean_email.split("@")[-1]
                sys_role = "Admin" if role in ("Admin", "Owner") else "Member"
                new_user = User(
                    email=clean_email,
                    name=name or clean_email.split("@")[0],
                    department=dept or "TGL Solutions",
                    auth_provider="google",
                    system_role=sys_role,
                    approval_status="approved",
                    approved_by="system",
                    approved_at=utcnow(),
                    domain=domain,
                )
                self._session.add(new_user)
                added_count += 1
            else:
                # Update department or name if existing user had default placeholder
                dirty = False
                if (
                    (not existing_user.department or existing_user.department == "TGL Solutions")
                    and dept
                    and dept != "TGL Solutions"
                ):
                    existing_user.department = dept
                    dirty = True
                if (
                    (not existing_user.name or existing_user.name == clean_email.split("@")[0])
                    and name
                    and name != clean_email.split("@")[0]
                ):
                    existing_user.name = name
                    dirty = True
                if dirty:
                    await self._session.flush()

        if added_count > 0:
            await self._session.flush()
        return added_count

    async def get_user_projects_map(self) -> dict[str, list[str]]:
        """Returns a mapping from lowercase email to list of project names they belong to."""
        from ragapp.modules.identity_project.models import Project, ProjectMember

        stmt = (
            select(func.lower(ProjectMember.email), Project.name)
            .join(Project, ProjectMember.project_id == Project.id)
            .where(ProjectMember.email.isnot(None))
        )
        res = await self._session.execute(stmt)
        proj_map: dict[str, list[str]] = {}
        for email, proj_name in res.all():
            if not email:
                continue
            e = email.strip().lower()
            proj_map.setdefault(e, [])
            if proj_name not in proj_map[e]:
                proj_map[e].append(proj_name)
        return proj_map

    async def list_users(
        self,
        status: str | None = None,
        role: str | None = None,
        search: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[list[User], int]:
        stmt = select(User)
        count_stmt = select(func.count(User.id))

        if status and status != "all":
            stmt = stmt.where(User.approval_status == status)
            count_stmt = count_stmt.where(User.approval_status == status)

        if role and role != "all":
            stmt = stmt.where(User.system_role == role)
            count_stmt = count_stmt.where(User.system_role == role)

        if search and search.strip():
            s = f"%{search.strip().lower()}%"
            filter_expr = or_(
                func.lower(User.name).like(s),
                func.lower(User.email).like(s),
                func.lower(User.department).like(s),
            )
            stmt = stmt.where(filter_expr)
            count_stmt = count_stmt.where(filter_expr)

        stmt = stmt.order_by(
            case((User.approval_status == "pending", 0), else_=1),
            User.created_at.desc(),
        ).limit(limit).offset(offset)

        total_res = await self._session.execute(count_stmt)
        total = total_res.scalar() or 0

        users_res = await self._session.execute(stmt)
        users = list(users_res.scalars().all())

        return users, total

    async def count_by_status(self) -> dict[str, int]:
        stmt = select(User.approval_status, func.count(User.id)).group_by(User.approval_status)
        res = await self._session.execute(stmt)
        counts = {row[0]: row[1] for row in res.all()}
        return {
            "total": sum(counts.values()),
            "pending": counts.get("pending", 0),
            "approved": counts.get("approved", 0),
            "rejected": counts.get("rejected", 0),
            "suspended": counts.get("suspended", 0),
        }

    async def create(self, user: User) -> User:
        self._session.add(user)
        await self._session.flush()
        return user

    async def update(self, user: User) -> User:
        user.updated_at = utcnow()
        await self._session.flush()
        return user


class AuditLogRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(
        self,
        user_email: str,
        action: str,
        target_type: str,
        target_id: str | None = None,
        details: dict[str, Any] | None = None,
        ip_address: str | None = None,
    ) -> AuditLog:
        log = AuditLog(
            user_email=user_email,
            action=action,
            target_type=target_type,
            target_id=target_id,
            details=details or {},
            ip_address=ip_address,
        )
        self._session.add(log)
        await self._session.flush()
        return log

    async def list_recent(self, limit: int = 50, action: str | None = None) -> list[AuditLog]:
        stmt = select(AuditLog)
        if action and action != "all":
            stmt = stmt.where(AuditLog.action == action)
        stmt = stmt.order_by(AuditLog.created_at.desc()).limit(limit)
        res = await self._session.execute(stmt)
        return list(res.scalars().all())


class SystemSettingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_settings(self) -> SystemSetting:
        stmt = select(SystemSetting).where(SystemSetting.id == 1)
        res = await self._session.execute(stmt)
        setting = res.scalar_one_or_none()
        if setting is None:
            cfg = get_settings()
            setting = SystemSetting(
                id=1,
                app_title="TGL Solutions RAG Pro",
                app_subtitle="RAG Studio Enterprise - Hệ thống tri thức dự án thông minh",
                logo_url="/logo.svg",
                logo_icon_url="/logo-icon.svg",
                allowed_domains=cfg.auth_allowed_domains if cfg.auth_allowed_domains else ["tgl-sol.com", "tgl-sol.net"],
                support_email="superadmin@tgl-sol.com",
            )
            self._session.add(setting)
            await self._session.flush()
        return setting

    async def update_settings(
        self,
        app_title: str,
        app_subtitle: str,
        logo_url: str,
        logo_icon_url: str,
        allowed_domains: list[str],
        support_email: str,
        updated_by: str | None = None,
    ) -> SystemSetting:
        setting = await self.get_settings()
        setting.app_title = app_title.strip()
        setting.app_subtitle = app_subtitle.strip()
        setting.logo_url = logo_url.strip()
        setting.logo_icon_url = logo_icon_url.strip()
        setting.allowed_domains = [d.strip().lower().lstrip("@") for d in allowed_domains if d.strip()]
        setting.support_email = support_email.strip()
        setting.updated_at = utcnow()
        setting.updated_by = updated_by
        await self._session.flush()
        return setting


class RefreshTokenRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(
        self,
        user_id: uuid.UUID,
        token_hash: str,
        expires_at: Any,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> RefreshToken:
        token = RefreshToken(
            user_id=user_id,
            token_hash=token_hash,
            expires_at=expires_at,
            is_revoked=False,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        self._session.add(token)
        await self._session.flush()
        return token

    async def get_by_hash(self, token_hash: str) -> RefreshToken | None:
        stmt = select(RefreshToken).where(RefreshToken.token_hash == token_hash)
        res = await self._session.execute(stmt)
        return res.scalar_one_or_none()

    async def revoke(self, token: RefreshToken, replaced_by: uuid.UUID | None = None) -> None:
        token.is_revoked = True
        if replaced_by is not None:
            token.replaced_by = replaced_by
        await self._session.flush()

    async def revoke_all_for_user(self, user_id: uuid.UUID) -> int:
        stmt = select(RefreshToken).where(
            RefreshToken.user_id == user_id,
            RefreshToken.is_revoked.is_(False),
        )
        res = await self._session.execute(stmt)
        tokens = res.scalars().all()
        count = 0
        for tok in tokens:
            tok.is_revoked = True
            count += 1
        if count > 0:
            await self._session.flush()
        return count


