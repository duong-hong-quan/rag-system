import logging
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from ragapp.api.deps import DbSession
from ragapp.core.rbac import (
    ADMIN_ROLES,
    ROLE_OWNER,
    can_read_tags,
    check_project_membership,
    is_global_admin,
    readable_tags,
)
from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.auth.security import get_current_user
from ragapp.modules.identity_project.models import AccessTag, Project, ProjectMember
from ragapp.modules.identity_project.repository import (
    AccessTagRepository,
    ProjectMemberRepository,
    ProjectRepository,
)
from ragapp.modules.identity_project.schemas import (
    AccessTagCreate,
    AccessTagOut,
    AvailableUserOut,
    DocumentCatalogItemOut,
    DocumentImportRequest,
    DocumentSummaryOut,
    ProjectCreateRequest,
    ProjectMemberBatchCreate,
    ProjectMemberCreate,
    ProjectMemberOut,
    ProjectOut,
    ProjectPermissionsOut,
    ProjectStatsOut,
)
from ragapp.modules.ingestion.repository import DocumentRepository
from ragapp.modules.openproject_sync.openproject_client import (
    parse_member_name_and_department,
    sanitize_to_ascii_email,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/projects", tags=["projects"])


def _to_project_out(project: Project) -> ProjectOut:
    return ProjectOut(
        id=str(project.id),
        name=project.name,
        description=project.description,
        created_by_email=project.created_by_email,
        created_at=project.created_at,
    )


def _to_member_out(m: ProjectMember) -> ProjectMemberOut:
    created_at = m.created_at if isinstance(getattr(m, "created_at", None), datetime) else datetime.now(UTC)
    return ProjectMemberOut(
        id=str(m.id),
        project_id=str(m.project_id),
        name=m.name,
        email=m.email,
        role=m.role,
        department=m.department,
        tags=list(m.tags) if m.tags else [],
        status=m.status,
        created_at=created_at,
        last_active_at=m.last_active_at,
    )


def _to_tag_out(tag: AccessTag, members_count: int = 0, docs_count: int = 0) -> AccessTagOut:
    return AccessTagOut(
        id=str(tag.id),
        project_id=str(tag.project_id) if tag.project_id else None,
        name=tag.name,
        description=tag.description,
        color=tag.color or "primary",
        is_custom=tag.project_id is not None,
        members_count=members_count,
        documents_count=docs_count,
        created_at=tag.created_at,
        updated_at=tag.updated_at,
    )



@router.post("", response_model=ProjectOut, status_code=201)
async def create_project(
    request: ProjectCreateRequest,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> ProjectOut:
    repo = ProjectRepository(session)
    if await repo.get_by_name(request.name) is not None:
        raise HTTPException(status_code=409, detail=f"Project '{request.name}' already exists")

    creator_email = current_user.email.strip().lower()
    project = await repo.add(
        Project(
            name=request.name,
            description=request.description,
            created_by_email=creator_email,
        )
    )

    # Automatically grant the creator Owner role in the new project
    member_repo = ProjectMemberRepository(session)
    await member_repo.add(
        ProjectMember(
            project_id=project.id,
            name=current_user.name,
            email=creator_email,
            role=ROLE_OWNER,
            department=current_user.department,
            tags=["Owner", "Admin", "confidential", "internal", "public"],
            status="active",
        )
    )
    await session.commit()
    return _to_project_out(project)


@router.get("", response_model=list[ProjectOut])
async def list_projects(
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> list[ProjectOut]:
    project_repo = ProjectRepository(session)
    if is_global_admin(current_user):
        projects = await project_repo.list_all()
        return [_to_project_out(p) for p in projects]

    user_email = current_user.email.strip().lower()
    member_repo = ProjectMemberRepository(session)
    member_project_ids = await member_repo.list_project_ids_for_email(user_email)

    created_stmt = select(Project.id).where(Project.created_by_email == user_email)
    created_ids = list((await session.execute(created_stmt)).scalars().all())

    allowed_ids = list(set(member_project_ids + created_ids))
    projects = await project_repo.list_by_ids(allowed_ids)
    return [_to_project_out(p) for p in projects]


@router.get("/stats/summary", response_model=ProjectStatsOut)
async def get_global_stats(
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> ProjectStatsOut:
    """Returns global totals across all projects for chunks, documents, and members."""
    from sqlalchemy import func, select

    from ragapp.modules.ingestion.models import Document
    from ragapp.modules.retrieval.models import Chunk

    chunk_stmt = select(func.count(Chunk.id))
    total_chunks = (await session.execute(chunk_stmt)).scalar_one() or 0

    doc_stmt = select(func.count(Document.id))
    total_docs = (await session.execute(doc_stmt)).scalar_one() or 0

    member_stmt = select(func.count(ProjectMember.id))
    total_members = (await session.execute(member_stmt)).scalar_one() or 0

    return ProjectStatsOut(
        project_id=None,
        total_documents=total_docs,
        total_chunks=total_chunks,
        total_members=total_members,
    )


@router.get("/{project_id}/stats", response_model=ProjectStatsOut)
async def get_project_stats(
    project_id: uuid.UUID, session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> ProjectStatsOut:
    """Returns totals for a specific project: chunks, documents, and members."""
    await check_project_membership(project_id, current_user, session)
    from sqlalchemy import func, select

    from ragapp.modules.ingestion.models import Document, DocumentVersion
    from ragapp.modules.retrieval.models import Chunk

    if await ProjectRepository(session).get(project_id) is None:
        raise HTTPException(status_code=404, detail="Unknown project_id")

    chunk_stmt = (
        select(func.count(Chunk.id))
        .join(DocumentVersion, Chunk.document_version_id == DocumentVersion.id)
        .join(Document, DocumentVersion.document_id == Document.id)
        .where(Document.project_id == project_id)
    )
    total_chunks = (await session.execute(chunk_stmt)).scalar_one() or 0

    doc_stmt = select(func.count(Document.id)).where(Document.project_id == project_id)
    total_docs = (await session.execute(doc_stmt)).scalar_one() or 0

    member_stmt = select(func.count(ProjectMember.id)).where(ProjectMember.project_id == project_id)
    total_members = (await session.execute(member_stmt)).scalar_one() or 0

    return ProjectStatsOut(
        project_id=str(project_id),
        total_documents=total_docs,
        total_chunks=total_chunks,
        total_members=total_members,
    )


@router.get("/{project_id}", response_model=ProjectOut)
async def get_project(
    project_id: uuid.UUID, session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> ProjectOut:
    await check_project_membership(project_id, current_user, session)
    project = await ProjectRepository(session).get(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Unknown project_id")
    return _to_project_out(project)


@router.get("/{project_id}/documents", response_model=list[DocumentSummaryOut])
async def list_project_documents(
    project_id: uuid.UUID, session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> list[DocumentSummaryOut]:
    """One row per logical document with its latest version's metadata —
    the "document history" view for a project."""
    member = await check_project_membership(project_id, current_user, session)
    if await ProjectRepository(session).get(project_id) is None:
        raise HTTPException(status_code=404, detail="Unknown project_id")

    allowed = readable_tags(member)
    documents = await DocumentRepository(session).list_by_project(project_id)
    summaries = []
    for document in documents:
        visible = [v for v in document.versions if can_read_tags(allowed, [v.access_tag])]
        if document.versions and not visible:
            continue
        latest = visible[-1] if visible else None
        summaries.append(
            DocumentSummaryOut(
                id=str(document.id),
                title=document.title,
                version_count=len(visible),
                latest_version_number=latest.version_number if latest else None,
                latest_access_tag=latest.access_tag if latest else None,
                latest_uploaded_at=latest.created_at if latest else None,
            )
        )
    return summaries


@router.get("/{project_id}/members", response_model=list[ProjectMemberOut])
async def list_project_members(
    project_id: uuid.UUID, session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> list[ProjectMemberOut]:
    await check_project_membership(project_id, current_user, session)
    if await ProjectRepository(session).get(project_id) is None:
        raise HTTPException(status_code=404, detail="Unknown project_id")

    repo = ProjectMemberRepository(session)
    members = await repo.list_by_project(project_id)

    # Automatically purge any legacy mock member data (e.g. alex.dang@acme-corp.internal)
    mock_members = [
        m for m in members if "acme-corp.internal" in m.email or m.name == "Alex Dang"
    ]
    if mock_members:
        for m in mock_members:
            await session.delete(m)
        await session.commit()
        members = [m for m in members if m not in mock_members]

    # Clean up and normalize any legacy rows with invalid task types as roles, department in names, or malformed emails
    dirty = False
    for m in members:
        if m.role in ("Bug", "Task", "Feature"):
            m.role = "Developer"
            dirty = True
        clean_name, extracted_dept = parse_member_name_and_department(m.name)
        if clean_name != m.name:
            m.name = clean_name
            if m.department in ("Engineering", "", None):
                m.department = extracted_dept
            dirty = True
        if (
            any(ord(c) > 127 for c in m.email)
            or m.email.endswith("@openproject.internal")
            or m.email.startswith(("department.", "unit.", "center.", "dept."))
        ):
            m.email = sanitize_to_ascii_email(m.name)
            dirty = True
    if dirty:
        await session.commit()

    return [_to_member_out(m) for m in members]


@router.post("/{project_id}/members", response_model=ProjectMemberOut, status_code=201)
async def create_project_member(
    project_id: uuid.UUID,
    request: ProjectMemberCreate,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> ProjectMemberOut:
    await check_project_membership(
        project_id, current_user, session, allowed_roles=ADMIN_ROLES, action="member:invite"
    )

    clean_email = request.email.strip().lower()
    repo = ProjectMemberRepository(session)
    member = await repo.add(
        ProjectMember(
            project_id=project_id,
            name=request.name,
            email=clean_email,
            role=request.role,
            department=request.department,
            tags=request.tags,
            status="active",
        )
    )

    from ragapp.modules.auth.models import User, utcnow
    from ragapp.modules.auth.repository import UserRepository

    user_repo = UserRepository(session)
    existing_user = await user_repo.get_by_email(clean_email)
    if not existing_user and "@" in clean_email:
        domain = clean_email.split("@")[-1]
        sys_role = "Admin" if request.role in ("Admin", "Owner") else "Member"
        new_user = User(
            email=clean_email,
            name=request.name or clean_email.split("@")[0],
            department=request.department or "TGL Solutions",
            auth_provider="google",
            system_role=sys_role,
            approval_status="approved",
            approved_by=current_user.email if current_user else "system",
            approved_at=utcnow(),
            domain=domain,
        )
        session.add(new_user)

    await session.commit()

    try:
        from ragapp.modules.notifications.repository import send_notification

        await send_notification(
            session=session,
            title="Cấp quyền thành viên dự án",
            message=f"Thành viên {request.name} ({request.email}) đã được cấp quyền vai trò {request.role}.",
            type="info",
            user_email=request.email.strip().lower(),
            project_id=project_id,
            link="/members",
        )
        await session.commit()
    except Exception:
        logger.warning("Could not create the member role notification", exc_info=True)

    return _to_member_out(member)


@router.post("/{project_id}/members/batch", response_model=list[ProjectMemberOut], status_code=201)
async def create_project_members_batch(
    project_id: uuid.UUID,
    request: ProjectMemberBatchCreate,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> list[ProjectMemberOut]:
    """Batch-add multiple registered users to a project at once."""
    await check_project_membership(
        project_id, current_user, session, allowed_roles=ADMIN_ROLES, action="member:invite"
    )

    if not request.user_ids:
        return []

    from ragapp.modules.auth.repository import UserRepository
    user_repo = UserRepository(session)
    member_repo = ProjectMemberRepository(session)

    existing_members = await member_repo.list_by_project(project_id)
    existing_emails = {m.email.strip().lower() for m in existing_members}

    created_members: list[ProjectMember] = []

    for raw_uid in request.user_ids:
        try:
            uid = uuid.UUID(raw_uid)
            user = await user_repo.get_by_id(uid)
        except Exception:
            user = await user_repo.get_by_email(raw_uid)

        if not user:
            continue

        clean_email = user.email.strip().lower()
        if clean_email in existing_emails:
            continue

        member = await member_repo.add(
            ProjectMember(
                project_id=project_id,
                name=user.name,
                email=clean_email,
                role=request.role,
                department=user.department or "TGL Solutions",
                tags=request.tags,
                status="active",
            )
        )
        existing_emails.add(clean_email)
        created_members.append(member)

        try:
            from ragapp.modules.notifications.repository import send_notification
            await send_notification(
                session=session,
                title="Cấp quyền thành viên dự án",
                message=f"Bạn đã được thêm vào dự án với vai trò {request.role}.",
                type="info",
                user_email=clean_email,
                project_id=project_id,
                link="/members",
            )
        except Exception:
            logger.warning("Could not create the member added notification", exc_info=True)

    await session.commit()
    return [_to_member_out(m) for m in created_members]


@router.put("/{project_id}/members/{member_id}", response_model=ProjectMemberOut)
async def update_project_member(
    project_id: uuid.UUID,
    member_id: uuid.UUID,
    request: ProjectMemberCreate,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> ProjectMemberOut:
    await check_project_membership(
        project_id, current_user, session, allowed_roles=ADMIN_ROLES, action="member:update_role"
    )

    repo = ProjectMemberRepository(session)
    member = await repo.get(member_id)
    if member is None or member.project_id != project_id:
        raise HTTPException(status_code=404, detail="Unknown member_id")

    if member.role == ROLE_OWNER and not is_global_admin(current_user):
        caller_member = await repo.get_by_project_and_email(project_id, current_user.email)
        if not caller_member or caller_member.role != ROLE_OWNER:
            raise HTTPException(
                status_code=403,
                detail="Chỉ Chủ sở hữu (Owner) mới có quyền chỉnh sửa tài khoản Owner của dự án.",
            )

    clean_name, dept = parse_member_name_and_department(request.name, default_dept=request.department)
    member.name = clean_name
    member.email = request.email.strip().lower()
    member.role = request.role
    member.department = dept
    if request.tags is not None:
        member.tags = request.tags
    await session.commit()
    return _to_member_out(member)


@router.post("/{project_id}/members/sync", response_model=list[ProjectMemberOut])
async def sync_project_members_from_openproject(
    project_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> list[ProjectMemberOut]:
    """Manually triggers authentic member synchronization directly from OpenProject for the project."""
    await check_project_membership(
        project_id, current_user, session, allowed_roles=ADMIN_ROLES, action="member:invite"
    )

    from ragapp.modules.openproject_sync.models import OpenProjectConfig
    from ragapp.modules.openproject_sync.sync_service import OpenProjectSyncService

    stmt = select(OpenProjectConfig).where(OpenProjectConfig.project_id == project_id)
    config = (await session.execute(stmt)).scalar_one_or_none()
    if config is None or not config.is_active:
        raise HTTPException(
            status_code=400,
            detail="Dự án chưa được cấu hình tích hợp OpenProject hoặc cấu hình chưa kích hoạt.",
        )

    sync_service = OpenProjectSyncService(session)
    updated_members = await sync_service.sync_project_members(project_id, config)
    await session.commit()
    return [_to_member_out(m) for m in updated_members]


@router.delete("/{project_id}/members/{member_id}", status_code=204)
async def delete_project_member(
    project_id: uuid.UUID,
    member_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> None:
    await check_project_membership(
        project_id, current_user, session, allowed_roles=ADMIN_ROLES, action="member:remove"
    )

    repo = ProjectMemberRepository(session)
    member = await repo.get(member_id)
    if member is None or member.project_id != project_id:
        raise HTTPException(status_code=404, detail="Unknown member_id")

    if member.role == ROLE_OWNER:
        raise HTTPException(
            status_code=403,
            detail="Không thể xóa Chủ sở hữu (Owner) khỏi dự án.",
        )

    deleted = await repo.delete(member_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Unknown member_id")
    await session.commit()


@router.delete("/{project_id}", status_code=204)
async def delete_project_endpoint(
    project_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> None:
    """Deletes a project. Only Owner or Global Admin is authorized."""
    if not is_global_admin(current_user):
        member = await ProjectMemberRepository(session).get_by_project_and_email(
            project_id, current_user.email
        )
        project = await ProjectRepository(session).get(project_id)
        if not project:
            raise HTTPException(status_code=404, detail="Unknown project_id")
        user_email = current_user.email.strip().lower()
        is_owner = (member and member.role == ROLE_OWNER) or (
            project.created_by_email and project.created_by_email.strip().lower() == user_email
        )
        if not is_owner:
            raise HTTPException(
                status_code=403,
                detail="Chỉ Chủ sở hữu (Owner) hoặc Quản trị viên hệ thống mới có quyền xóa dự án.",
            )

    repo = ProjectRepository(session)
    deleted = await repo.delete(project_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Unknown project_id")
    await session.commit()


@router.get("/{project_id}/my-permissions", response_model=ProjectPermissionsOut)
async def get_my_project_permissions(
    project_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> ProjectPermissionsOut:
    """Returns the effective permission actions for the current user in the given project."""
    from ragapp.core.policy_engine import (
        PolicyDecisionEngine,
        normalize_project_role_code,
        normalize_system_role_code,
    )

    if is_global_admin(current_user):
        return ProjectPermissionsOut(
            project_id=str(project_id),
            role="super_admin" if current_user.role == "Super Admin" else "system_admin",
            actions=["*"],
        )

    project_repo = ProjectRepository(session)
    project = await project_repo.get(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Unknown project_id")

    user_email = current_user.email.strip().lower()
    member = await ProjectMemberRepository(session).get_by_project_and_email(
        project_id, user_email
    )

    if (
        not member
        and project.created_by_email
        and project.created_by_email.strip().lower() == user_email
    ):
        member = await ProjectMemberRepository(session).add(
            ProjectMember(
                project_id=project_id,
                name=current_user.name,
                email=user_email,
                role=ROLE_OWNER,
                department=current_user.department,
                tags=["Owner", "Admin", "confidential", "internal", "public"],
                status="active",
            )
        )
        await session.commit()

    if not member or member.status != "active":
        raise HTTPException(
            status_code=403,
            detail=f"Tài khoản '{user_email}' chưa được cấp quyền truy cập vào dự án '{project.name}'.",
        )

    role_codes = [
        normalize_system_role_code(current_user.role),
        normalize_project_role_code(member.role),
    ]
    effective_actions: set[str] = set()
    for rc in role_codes:
        acts = await PolicyDecisionEngine.get_effective_actions_for_role(rc, session)
        effective_actions.update(acts)

    return ProjectPermissionsOut(
        project_id=str(project_id),
        role=member.role,
        actions=sorted(effective_actions),
    )


@router.get("/{project_id}/available-users", response_model=list[AvailableUserOut])
async def list_available_users_for_project(
    project_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> list[AvailableUserOut]:
    """Fetch users from the database/system who can be invited/added to the project."""
    await check_project_membership(
        project_id, current_user, session, allowed_roles=ADMIN_ROLES, action="member:read"
    )
    from ragapp.modules.auth.repository import UserRepository

    user_repo = UserRepository(session)
    await user_repo.sync_from_project_members()

    users, _ = await user_repo.list_users(limit=500)

    member_repo = ProjectMemberRepository(session)
    existing_members = await member_repo.list_by_project(project_id)
    member_map = {m.email.strip().lower(): m for m in existing_members}

    outs = []
    for u in users:
        u_email = u.email.strip().lower()
        curr_m = member_map.get(u_email)
        outs.append(
            AvailableUserOut(
                id=str(u.id),
                email=u.email,
                name=u.name,
                department=u.department,
                avatar=u.avatar,
                system_role=u.system_role,
                is_member=curr_m is not None,
                current_role=curr_m.role if curr_m else None,
            )
        )
    return outs


@router.get("/{project_id}/tags", response_model=list[AccessTagOut])
async def list_project_tags(
    project_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> list[AccessTagOut]:
    """List all access tags (system defaults + project custom tags) with usage stats."""
    await check_project_membership(project_id, current_user, session)
    tag_repo = AccessTagRepository(session)
    tags = await tag_repo.list_for_project(project_id)

    member_repo = ProjectMemberRepository(session)
    members = await member_repo.list_by_project(project_id)

    from ragapp.modules.ingestion.repository import DocumentRepository

    docs = await DocumentRepository(session).list_by_project(project_id)

    results = []
    for tag in tags:
        m_count = sum(1 for m in members if m.tags and tag.name in m.tags)
        d_count = sum(
            1 for d in docs for v in d.versions if v.access_tag == tag.name
        )
        results.append(_to_tag_out(tag, members_count=m_count, docs_count=d_count))
    return results


@router.post("/{project_id}/tags", response_model=AccessTagOut, status_code=201)
async def create_project_tag(
    project_id: uuid.UUID,
    request: AccessTagCreate,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> AccessTagOut:
    """Create a new access tag with clear security annotation and color."""
    await check_project_membership(
        project_id, current_user, session, allowed_roles=ADMIN_ROLES, action="member:invite"
    )
    tag_repo = AccessTagRepository(session)
    clean_name = request.name.strip()
    existing = await tag_repo.get_by_project_and_name(project_id, clean_name)
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Thẻ tag '{clean_name}' đã tồn tại trong dự án",
        )

    tag = await tag_repo.add(
        AccessTag(
            project_id=project_id,
            name=clean_name,
            description=request.description.strip(),
            color=request.color or "primary",
        )
    )
    await session.commit()
    return _to_tag_out(tag, members_count=0, docs_count=0)


@router.delete("/{project_id}/tags/{tag_id}")
async def delete_project_tag(
    project_id: uuid.UUID,
    tag_id: uuid.UUID,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> dict[str, str]:
    """Delete a custom project access tag."""
    await check_project_membership(
        project_id, current_user, session, allowed_roles=ADMIN_ROLES, action="member:invite"
    )
    tag_repo = AccessTagRepository(session)
    tag = await tag_repo.get(tag_id)
    if not tag:
        raise HTTPException(status_code=404, detail="Không tìm thấy thẻ tag")
    if tag.project_id is None:
        raise HTTPException(status_code=400, detail="Không thể xóa thẻ tag hệ thống mặc định")
    if tag.project_id != project_id:
        raise HTTPException(status_code=403, detail="Không có quyền xóa thẻ tag của dự án khác")
    await tag_repo.delete(tag_id)
    await session.commit()
    return {"status": "success", "message": f"Đã xóa thẻ tag '{tag.name}'"}


@router.get("/documents/system-catalog", response_model=list[DocumentCatalogItemOut])
async def get_system_documents_catalog(
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> list[DocumentCatalogItemOut]:
    """Lists all available documents in the system database for selection/importing."""
    from ragapp.modules.ingestion.repository import DocumentRepository

    doc_repo = DocumentRepository(session)
    docs = await doc_repo.list_all()

    proj_repo = ProjectRepository(session)
    proj_map = {p.id: p.name for p in await proj_repo.list_all()}

    access: dict[uuid.UUID, set[str] | None] = {}
    if not is_global_admin(current_user):
        email = current_user.email.strip().lower()
        member_repo = ProjectMemberRepository(session)
        for pid in await member_repo.list_project_ids_for_email(email):
            access[pid] = readable_tags(await member_repo.get_by_project_and_email(pid, email))
        docs = [
            d
            for d in docs
            if d.project_id in access
            and can_read_tags(access[d.project_id], [v.access_tag for v in d.versions])
        ]

    items = []
    for d in docs:
        latest = d.versions[-1] if d.versions else None
        p_name = proj_map.get(d.project_id, "Kho chung")
        items.append(
            DocumentCatalogItemOut(
                id=str(d.id),
                project_id=str(d.project_id),
                project_name=p_name,
                title=d.title,
                version_count=len(d.versions),
                latest_version_number=latest.version_number if latest else None,
                latest_access_tag=latest.access_tag if latest else None,
                size_bytes=latest.size_bytes if latest else None,
                latest_uploaded_at=latest.created_at if latest else None,
            )
        )
    return items


@router.post("/{project_id}/documents/import", response_model=list[DocumentSummaryOut])
async def import_documents_to_project(
    project_id: uuid.UUID,
    request: DocumentImportRequest,
    session: DbSession,
    current_user: UserProfile = Depends(get_current_user),
) -> list[DocumentSummaryOut]:
    """Imports/clones existing documents from the database catalog into the target project repository."""
    await check_project_membership(
        project_id, current_user, session, allowed_roles=ADMIN_ROLES, action="document:create"
    )
    from ragapp.modules.ingestion.models import Document, DocumentVersion
    from ragapp.modules.ingestion.repository import DocumentRepository
    from ragapp.modules.retrieval.models import Chunk

    doc_repo = DocumentRepository(session)
    imported_docs = []

    for doc_id_str in request.document_ids:
        try:
            doc_uuid = uuid.UUID(doc_id_str)
        except ValueError:
            continue
        orig = await doc_repo.get_with_versions(doc_uuid)
        if not orig:
            continue

        # If document is already in this project, skip
        if orig.project_id == project_id:
            continue

        # Copying a document must not widen access to it
        if not is_global_admin(current_user):
            if orig.project_id is None:
                raise HTTPException(status_code=403, detail="Không được phép sao chép tài liệu này")
            source_member = await check_project_membership(
                orig.project_id, current_user, session, action="document:read"
            )
            if not can_read_tags(
                readable_tags(source_member), [v.access_tag for v in orig.versions]
            ):
                raise HTTPException(status_code=403, detail="Không được phép sao chép tài liệu này")

        # Clone logical document
        new_doc = Document(project_id=project_id, title=orig.title)
        session.add(new_doc)
        await session.flush()

        # Clone versions and chunks
        for v in orig.versions:
            new_v = DocumentVersion(
                document_id=new_doc.id,
                version_number=v.version_number,
                source_format=v.source_format,
                content_hash=v.content_hash,
                access_tag=v.access_tag,
                storage_key=v.storage_key,
                original_filename=v.original_filename,
                size_bytes=v.size_bytes,
                doc_metadata=v.doc_metadata,
            )
            session.add(new_v)
            await session.flush()

            # Fetch and clone chunks
            stmt = select(Chunk).where(Chunk.document_version_id == v.id)
            chunks_res = await session.execute(stmt)
            for c in chunks_res.scalars().all():
                new_c = Chunk(
                    document_version_id=new_v.id,
                    chunk_index=c.chunk_index,
                    text=c.text,
                    access_tag=c.access_tag,
                    embedding=c.embedding,
                    chunk_metadata=c.chunk_metadata,
                )
                session.add(new_c)

        imported_docs.append(new_doc)

    await session.commit()

    # Return document summaries
    out = []
    for d in imported_docs:
        doc_full = await doc_repo.get_with_versions(d.id)
        latest = doc_full.versions[-1] if doc_full and doc_full.versions else None
        out.append(
            DocumentSummaryOut(
                id=str(d.id),
                title=d.title,
                version_count=len(doc_full.versions) if doc_full else 1,
                latest_version_number=latest.version_number if latest else 1,
                latest_access_tag=latest.access_tag if latest else "internal",
                latest_uploaded_at=latest.created_at if latest else None,
            )
        )
    return out



