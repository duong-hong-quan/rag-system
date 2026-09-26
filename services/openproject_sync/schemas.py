"""Schemas for the standalone OpenProject Sync microservice."""

from pydantic import BaseModel, Field


class OpenProjectConfigRequest(BaseModel):
    base_url: str = Field(..., description="OpenProject Base URL (e.g. https://community.openproject.org)")
    api_key: str = Field(..., description="OpenProject API key or apikey:...")
    openproject_project_identifier: str = Field(..., description="Project identifier or ID in OpenProject")


class OpenProjectTestRequest(BaseModel):
    base_url: str = Field(..., description="OpenProject Base URL")
    api_key: str = Field(..., description="OpenProject API key")
    openproject_project_identifier: str | None = Field(default=None, description="Optional project identifier")


class OpenProjectTestResponse(BaseModel):
    success: bool
    message: str
    status_code: int


class WorkPackageItem(BaseModel):
    id: int
    subject: str
    markdown_content: str
    content_hash: str
    comments_count: int = 0
    updated_at: str | None = None


class WorkPackagesFetchResponse(BaseModel):
    success: bool
    total: int
    work_packages: list[WorkPackageItem]


class ProjectMemberItem(BaseModel):
    name: str
    email: str
    department: str
    role: str
    access_tags: list[str] = Field(default_factory=list)


class ProjectMembersFetchResponse(BaseModel):
    success: bool
    total: int
    members: list[ProjectMemberItem]


class SyncFetchAllResponse(BaseModel):
    success: bool
    total_work_packages: int
    total_members: int
    work_packages: list[WorkPackageItem]
    members: list[ProjectMemberItem]
