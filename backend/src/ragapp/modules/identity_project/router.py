import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from ragapp.api.deps import DbSession
from ragapp.core.rbac import (
    ADMIN_ROLES,
    ROLE_OWNER,
    check_project_membership,
    is_global_admin,
)
from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.auth.security import get_current_user, get_optional_user
from ragapp.modules.identity_project.models import Project, ProjectMember
from ragapp.modules.identity_project.repository import ProjectMemberRepository, ProjectRepository
from ragapp.modules.identity_project.schemas import (
    DocumentSummaryOut,
    ProjectCreateRequest,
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
    return ProjectMemberOut(
        id=str(m.id),
        project_id=str(m.project_id),
        name=m.name,
        email=m.email,
        role=m.role,
        department=m.department,
        tags=list(m.tags) if m.tags else [],
        status=m.status,
        created_at=m.created_at,
        last_active_at=m.last_active_at,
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
    current_user: UserProfile | None = Depends(get_optional_user),
) -> list[ProjectOut]:
    project_repo = ProjectRepository(session)
    if current_user is None or is_global_admin(current_user):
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
async def get_global_stats(session: DbSession) -> ProjectStatsOut:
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
async def get_project_stats(project_id: uuid.UUID, session: DbSession) -> ProjectStatsOut:
    """Returns totals for a specific project: chunks, documents, and members."""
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
async def get_project(project_id: uuid.UUID, session: DbSession) -> ProjectOut:
    project = await ProjectRepository(session).get(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Unknown project_id")
    return _to_project_out(project)


@router.get("/{project_id}/documents", response_model=list[DocumentSummaryOut])
async def list_project_documents(
    project_id: uuid.UUID, session: DbSession
) -> list[DocumentSummaryOut]:
    """One row per logical document with its latest version's metadata —
    the "document history" view for a project."""
    if await ProjectRepository(session).get(project_id) is None:
        raise HTTPException(status_code=404, detail="Unknown project_id")

    documents = await DocumentRepository(session).list_by_project(project_id)
    summaries = []
    for document in documents:
        latest = document.versions[-1] if document.versions else None
        summaries.append(
            DocumentSummaryOut(
                id=str(document.id),
                title=document.title,
                version_count=len(document.versions),
                latest_version_number=latest.version_number if latest else None,
                latest_access_tag=latest.access_tag if latest else None,
                latest_uploaded_at=latest.created_at if latest else None,
            )
        )
    return summaries


@router.get("/{project_id}/members", response_model=list[ProjectMemberOut])
async def list_project_members(
    project_id: uuid.UUID, session: DbSession
) -> list[ProjectMemberOut]:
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
        pass

    return _to_member_out(member)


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


