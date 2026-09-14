"""Pydantic schemas for authentication and SSO."""

from pydantic import BaseModel, Field


class GoogleAuthRequest(BaseModel):
    id_token: str = Field(..., description="Google ID Token from Google Identity Services")
    access_token: str | None = Field(None, description="Optional Google OAuth Access Token")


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
