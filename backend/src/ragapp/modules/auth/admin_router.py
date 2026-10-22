"""Super Admin Router for User Management, Approval Queue, RBAC, and Audit Logs."""

import logging
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status

from ragapp.api.deps import DbSession
from ragapp.core.policy_engine import PolicyDecisionEngine
from ragapp.modules.auth.repository import (
    AuditLogRepository,
    SystemSettingRepository,
    UserRepository,
)
from ragapp.modules.auth.schemas import (
    AuditLogListResponse,
    AuditLogOut,
    SecurityMatrixOut,
    SecurityMatrixUpdateRequest,
    SystemSettingsOut,
    SystemSettingsUpdate,
    UserApproveRequest,
    UserListResponse,
    UserOut,
    UserProfile,
    UserRoleUpdateRequest,
    UserStatusUpdateRequest,
)
from ragapp.modules.auth.security import require_super_admin
from ragapp.modules.auth.security_repository import SecurityRepository
from ragapp.modules.auth.seed import ensure_superadmin_seeded

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/users", response_model=UserListResponse)
async def list_users(
    session: DbSession,
    status_filter: str = Query("all", alias="status"),
    role: str = Query("all"),
    search: str = Query(""),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_admin: UserProfile = Depends(require_super_admin),
) -> UserListResponse:
    """List system users with filtering by approval status, role, and search query."""
    await ensure_superadmin_seeded(session)
    user_repo = UserRepository(session)
    await user_repo.sync_from_project_members()

    users, total = await user_repo.list_users(
        status=status_filter if status_filter != "all" else None,
        role=role if role != "all" else None,
        search=search if search.strip() else None,
        limit=limit,
        offset=offset,
    )
    counts = await user_repo.count_by_status()
    proj_map = await user_repo.get_user_projects_map()

    user_outs: list[UserOut] = []
    for u in users:
        u_out = UserOut.model_validate(u)
        user_projects = proj_map.get(u.email.lower(), [])
        u_out.projects = user_projects
        u_out.project_count = len(user_projects)
        user_outs.append(u_out)

    return UserListResponse(
        users=user_outs,
        total=total,
        counts=counts,
    )


@router.get("/users/{user_id}", response_model=UserOut)
async def get_user_detail(
    user_id: uuid.UUID,
    session: DbSession,
    current_admin: UserProfile = Depends(require_super_admin),
) -> UserOut:
    """Get single user details by ID, including assigned project information."""
    user_repo = UserRepository(session)
    user = await user_repo.get_by_id(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Người dùng không tồn tại")

    proj_map = await user_repo.get_user_projects_map()
    user_projects = proj_map.get(user.email.lower(), [])
    u_out = UserOut.model_validate(user)
    u_out.projects = user_projects
    u_out.project_count = len(user_projects)
    return u_out


@router.post("/users/{user_id}/approve", response_model=UserOut)
async def approve_user(
    user_id: uuid.UUID,
    session: DbSession,
    request: UserApproveRequest | None = None,
    current_admin: UserProfile = Depends(require_super_admin),
) -> UserOut:
    """Approve a pending user and grant initial system role."""
    user_repo = UserRepository(session)
    audit_repo = AuditLogRepository(session)

    user = await user_repo.get_by_id(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Người dùng không tồn tại")

    system_role = request.system_role if request and request.system_role else "Viewer"
    department = request.department if request and request.department else user.department

    user.approval_status = "approved"
    user.approved_by = current_admin.email
    user.approved_at = datetime.now(UTC)
    user.system_role = system_role
    if department:
        user.department = department

    await user_repo.update(user)
    await audit_repo.create(
        user_email=current_admin.email,
        action="user_approved",
        target_type="user",
        target_id=str(user.id),
        details={"approved_user": user.email, "role": system_role, "department": department},
    )
    await session.commit()

    logger.info("User %s approved by %s as %s", user.email, current_admin.email, system_role)
    return UserOut.model_validate(user)


@router.post("/users/{user_id}/reject", response_model=UserOut)
async def reject_user(
    user_id: uuid.UUID,
    session: DbSession,
    current_admin: UserProfile = Depends(require_super_admin),
) -> UserOut:
    """Reject a pending user."""
    user_repo = UserRepository(session)
    audit_repo = AuditLogRepository(session)

    user = await user_repo.get_by_id(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Người dùng không tồn tại")

    user.approval_status = "rejected"
    user.approved_by = current_admin.email
    user.approved_at = datetime.now(UTC)

    await user_repo.update(user)
    await audit_repo.create(
        user_email=current_admin.email,
        action="user_rejected",
        target_type="user",
        target_id=str(user.id),
        details={"rejected_user": user.email},
    )
    await session.commit()

    logger.info("User %s rejected by %s", user.email, current_admin.email)
    return UserOut.model_validate(user)


@router.put("/users/{user_id}/status", response_model=UserOut)
async def update_user_status(
    user_id: uuid.UUID,
    request: UserStatusUpdateRequest,
    session: DbSession,
    current_admin: UserProfile = Depends(require_super_admin),
) -> UserOut:
    """Suspend or reactivate a user."""
    user_repo = UserRepository(session)
    audit_repo = AuditLogRepository(session)

    user = await user_repo.get_by_id(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Người dùng không tồn tại")

    if user.email.lower() == current_admin.email.lower() and request.status in ("suspended", "rejected"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không thể tự khóa tài khoản của chính mình",
        )

    old_status = user.approval_status
    user.approval_status = request.status
    if request.status == "approved" and not user.approved_at:
        user.approved_by = current_admin.email
        user.approved_at = datetime.now(UTC)

    await user_repo.update(user)
    await audit_repo.create(
        user_email=current_admin.email,
        action="user_status_changed",
        target_type="user",
        target_id=str(user.id),
        details={"target_user": user.email, "old_status": old_status, "new_status": request.status},
    )
    await session.commit()

    logger.info("User %s status changed from %s to %s by %s", user.email, old_status, request.status, current_admin.email)
    return UserOut.model_validate(user)


@router.put("/users/{user_id}/role", response_model=UserOut)
async def update_user_role(
    user_id: uuid.UUID,
    request: UserRoleUpdateRequest,
    session: DbSession,
    current_admin: UserProfile = Depends(require_super_admin),
) -> UserOut:
    """Change a user's system role."""
    user_repo = UserRepository(session)
    audit_repo = AuditLogRepository(session)

    user = await user_repo.get_by_id(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Người dùng không tồn tại")

    valid_roles = {"Super Admin", "Admin", "Member", "Viewer"}
    if request.system_role not in valid_roles:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Vai trò không hợp lệ. Các vai trò được phép: {', '.join(sorted(valid_roles))}",
        )

    old_role = user.system_role
    user.system_role = request.system_role

    await user_repo.update(user)
    await audit_repo.create(
        user_email=current_admin.email,
        action="user_role_changed",
        target_type="user",
        target_id=str(user.id),
        details={"target_user": user.email, "old_role": old_role, "new_role": request.system_role},
    )
    await session.commit()

    logger.info("User %s role changed from %s to %s by %s", user.email, old_role, request.system_role, current_admin.email)
    return UserOut.model_validate(user)


@router.get("/audit-logs", response_model=AuditLogListResponse)
async def list_audit_logs(
    session: DbSession,
    limit: int = Query(50, ge=1, le=200),
    action: str = Query("all"),
    current_admin: UserProfile = Depends(require_super_admin),
) -> AuditLogListResponse:
    """List recent security audit logs."""
    audit_repo = AuditLogRepository(session)
    logs = await audit_repo.list_recent(limit=limit, action=action if action != "all" else None)
    return AuditLogListResponse(
        logs=[AuditLogOut.model_validate(log) for log in logs],
        total=len(logs),
    )


@router.get("/settings", response_model=SystemSettingsOut)
async def get_system_settings(
    session: DbSession,
    current_admin: UserProfile = Depends(require_super_admin),
) -> SystemSettingsOut:
    """Get current dynamic system settings (branding, allowed domains, support contact)."""
    setting_repo = SystemSettingRepository(session)
    setting = await setting_repo.get_settings()
    return SystemSettingsOut.model_validate(setting)


@router.put("/settings", response_model=SystemSettingsOut)
async def update_system_settings(
    request: SystemSettingsUpdate,
    session: DbSession,
    current_admin: UserProfile = Depends(require_super_admin),
) -> SystemSettingsOut:
    """Update dynamic system settings: title, subtitle, logo, allowed domains, and support email."""
    # Clean allowed domains
    cleaned_domains = [d.strip().lower().lstrip("@") for d in request.allowed_domains if d.strip()]
    if not cleaned_domains:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Danh sách domain cho phép không được để trống",
        )

    setting_repo = SystemSettingRepository(session)
    audit_repo = AuditLogRepository(session)

    old_setting = await setting_repo.get_settings()
    old_domains = list(old_setting.allowed_domains)
    old_title = old_setting.app_title

    updated = await setting_repo.update_settings(
        app_title=request.app_title,
        app_subtitle=request.app_subtitle,
        logo_url=request.logo_url,
        logo_icon_url=request.logo_icon_url,
        allowed_domains=cleaned_domains,
        support_email=request.support_email,
        updated_by=current_admin.email,
    )

    await audit_repo.create(
        user_email=current_admin.email,
        action="system_settings_updated",
        target_type="system",
        target_id="settings",
        details={
            "old_title": old_title,
            "new_title": updated.app_title,
            "old_domains": old_domains,
            "new_domains": updated.allowed_domains,
            "logo_url": updated.logo_url,
            "support_email": updated.support_email,
        },
    )
    await session.commit()

    logger.info("System settings updated by %s: domains=%s", current_admin.email, updated.allowed_domains)
    return SystemSettingsOut.model_validate(updated)


@router.get("/security/matrix", response_model=SecurityMatrixOut)
async def get_security_matrix(
    session: DbSession,
    current_admin: UserProfile = Depends(require_super_admin),
) -> SecurityMatrixOut:
    """Retrieve dynamic roles, actions, and current permission matrix."""
    sec_repo = SecurityRepository(session)
    data = await sec_repo.get_matrix()
    return SecurityMatrixOut(**data)


@router.put("/security/matrix", response_model=SecurityMatrixOut)
async def update_security_matrix(
    request: SecurityMatrixUpdateRequest,
    session: DbSession,
    current_admin: UserProfile = Depends(require_super_admin),
) -> SecurityMatrixOut:
    """Update dynamic permissions for roles in the security matrix."""
    sec_repo = SecurityRepository(session)
    audit_repo = AuditLogRepository(session)

    updated_data = await sec_repo.update_matrix(
        matrix=request.matrix,
        updated_by=current_admin.email,
    )

    # Invalidate PDP in-memory policy cache
    PolicyDecisionEngine.invalidate_cache()

    # Record security audit log
    await audit_repo.create(
        user_email=current_admin.email,
        action="security_matrix_updated",
        target_type="system",
        target_id="security_matrix",
        details={"updated_roles": list(request.matrix.keys())},
    )
    await session.commit()

    logger.info("Security matrix updated by %s for roles: %s", current_admin.email, list(request.matrix.keys()))
    return SecurityMatrixOut(**updated_data)


