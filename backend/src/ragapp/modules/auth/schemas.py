"""Pydantic schemas for authentication, users, and Super Admin RBAC."""

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class GoogleAuthRequest(BaseModel):
    id_token: str = Field(..., description="Google ID Token from Google Identity Services")
    access_token: str | None = Field(None, description="Optional Google OAuth Access Token")


class LocalLoginRequest(BaseModel):
    username: str = Field(..., description="Username or email address")
    password: str = Field(..., description="Plain password")


class UserProfile(BaseModel):
    id: str
    email: str
    name: str
    avatar: str | None = None
    role: str = "Member"
    department: str = "General"
    domain: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserProfile
    refresh_token: str | None = None


class RefreshTokenRequest(BaseModel):
    refresh_token: str | None = Field(None, description="Optional plain refresh token if not sent via HttpOnly cookie")


class MessageResponse(BaseModel):
    message: str
    detail: str | None = None


class AuthConfigResponse(BaseModel):
    google_client_id: str | None
    allowed_domains: list[str]
    app_title: str = "TGL Solutions RAG Pro"
    app_subtitle: str = "RAG Studio Enterprise - Hệ thống tri thức dự án thông minh"
    logo_url: str = "/logo.svg"
    logo_icon_url: str = "/logo-icon.svg"
    support_email: str = "superadmin@tgl-sol.com"


class SystemSettingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    app_title: str
    app_subtitle: str
    logo_url: str
    logo_icon_url: str
    allowed_domains: list[str]
    support_email: str
    updated_at: datetime | None = None
    updated_by: str | None = None


class SystemSettingsUpdate(BaseModel):
    app_title: str = Field(..., min_length=1, max_length=255, description="Application display title")
    app_subtitle: str = Field(..., max_length=500, description="Application display subtitle")
    logo_url: str = Field(..., min_length=1, max_length=500, description="Main logo image URL")
    logo_icon_url: str = Field(..., min_length=1, max_length=500, description="Square icon logo URL")
    allowed_domains: list[str] = Field(..., min_length=1, description="List of authorized Google Workspace domains")
    support_email: str = Field(..., min_length=3, max_length=255, description="Administrator contact / support email")



class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    username: str | None = None
    name: str
    avatar: str | None = None
    auth_provider: str
    system_role: str
    approval_status: str
    approved_by: str | None = None
    approved_at: datetime | None = None
    department: str | None = None
    domain: str | None = None
    created_at: datetime | None = None
    last_login_at: datetime | None = None
    project_count: int = 0
    projects: list[str] = Field(default_factory=list)


class UserListResponse(BaseModel):
    users: list[UserOut]
    total: int
    counts: dict[str, int]


class UserApproveRequest(BaseModel):
    system_role: str = Field("Viewer", description="System role to assign ('Viewer', 'Member', 'Admin', 'Super Admin')")
    department: str | None = Field(None, description="Optional department assignment")


class UserStatusUpdateRequest(BaseModel):
    status: str = Field(..., description="New status ('approved', 'rejected', 'suspended')")


class UserRoleUpdateRequest(BaseModel):
    system_role: str = Field(..., description="New system role ('Super Admin', 'Admin', 'Member', 'Viewer')")


class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_email: str
    action: str
    target_type: str
    target_id: str | None = None
    details: dict[str, Any]
    ip_address: str | None = None
    created_at: datetime


class AuditLogListResponse(BaseModel):
    logs: list[AuditLogOut]
    total: int


class SecurityRoleOut(BaseModel):
    id: str
    code: str
    name: str
    scope: str
    is_system_reserved: bool = False
    description: str | None = None


class SecurityActionOut(BaseModel):
    code: str
    category: str
    name: str
    description: str | None = None


class SecurityMatrixOut(BaseModel):
    roles: list[SecurityRoleOut]
    actions: list[SecurityActionOut]
    matrix: dict[str, list[str]]


class SecurityMatrixUpdateRequest(BaseModel):
    matrix: dict[str, list[str]] = Field(
        ...,
        description="Dictionary mapping role_code to list of allowed action_codes",
    )

