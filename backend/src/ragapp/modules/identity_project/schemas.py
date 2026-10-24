from datetime import datetime

from pydantic import BaseModel, Field


class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str | None = None


class ProjectOut(BaseModel):
    id: str
    name: str
    description: str | None
    created_by_email: str | None = None
    created_at: datetime


class DocumentSummaryOut(BaseModel):
    """One row per logical document — the "document history" list for a
    project. Latest-version fields are None if a document has no versions."""

    id: str
    title: str
    version_count: int
    latest_version_number: int | None
    latest_access_tag: str | None
    latest_uploaded_at: datetime | None


class ProjectMemberCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    email: str = Field(min_length=3, max_length=255)
    role: str = Field(default="Member", max_length=100)
    department: str = Field(default="General", max_length=100)
    tags: list[str] = Field(default_factory=list)


class ProjectMemberBatchCreate(BaseModel):
    user_ids: list[str] = Field(default_factory=list, description="List of user UUIDs to add")
    role: str = Field(default="Developer", max_length=100)
    tags: list[str] = Field(default_factory=list)


class ProjectMemberOut(BaseModel):
    id: str
    project_id: str
    name: str
    email: str
    role: str
    department: str
    tags: list[str]
    status: str
    created_at: datetime
    last_active_at: datetime | None


class ProjectStatsOut(BaseModel):
    project_id: str | None = None
    total_documents: int
    total_chunks: int
    total_members: int


class ProjectPermissionsOut(BaseModel):
    project_id: str
    role: str
    actions: list[str]


class AccessTagCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(min_length=1, max_length=1000)
    color: str = Field(default="primary", max_length=50)


class AccessTagOut(BaseModel):
    id: str
    project_id: str | None = None
    name: str
    description: str
    color: str
    is_custom: bool = False
    members_count: int = 0
    documents_count: int = 0
    created_at: datetime | None = None
    updated_at: datetime | None = None


class AvailableUserOut(BaseModel):
    id: str
    email: str
    name: str
    department: str | None = None
    avatar: str | None = None
    system_role: str = "Viewer"
    is_member: bool = False
    current_role: str | None = None


class DocumentCatalogItemOut(BaseModel):
    id: str
    project_id: str
    project_name: str
    title: str
    version_count: int
    latest_version_number: int | None
    latest_access_tag: str | None
    size_bytes: int | None = None
    latest_uploaded_at: datetime | None


class DocumentImportRequest(BaseModel):
    document_ids: list[str] = Field(min_length=1)


