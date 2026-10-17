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


class AuthConfigResponse(BaseModel):
    google_client_id: str | None
    allowed_domains: list[str]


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
