"""Pydantic request and response schemas for OpenProject synchronization."""

from datetime import datetime

from pydantic import BaseModel, Field


class OpenProjectConfigCreate(BaseModel):
    base_url: str = Field(default="", max_length=512)
    api_key: str = Field(default="", max_length=255)
    openproject_project_identifier: str = Field(default="", max_length=128)
    is_active: bool = True
    wireguard_conf: str | None = None


class OpenProjectConfigOut(BaseModel):
    id: str
    project_id: str
    base_url: str
    api_key: str = ""
    openproject_project_identifier: str
    is_active: bool
    wireguard_conf: str | None = None
    last_synced_at: datetime | None = None
    created_at: datetime


class OpenProjectServiceStatusResponse(BaseModel):
    is_configured: bool
    service_url: str | None = None
    is_healthy: bool
    service_name: str | None = None
    mode: str = "whitelisted_ip_service"
    message: str


class WireGuardConfigResponse(BaseModel):
    status: str
    message: str
    has_config: bool
    preview: str | None = None
    updated_at: datetime | None = None



class SyncTriggerResponse(BaseModel):
    status: str
    tickets_processed: int
    tickets_updated: int
    synced_at: datetime


class SyncJobResponse(BaseModel):
    job_id: str
    project_id: str
    status: str
    progress: int
    message: str


class SyncJobStatusResponse(BaseModel):
    job_id: str
    project_id: str
    status: str
    progress: int
    message: str
    tickets_processed: int = 0
    tickets_updated: int = 0
    total_tickets: int = 0
    error: str | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None


class OpenProjectTestConnectionRequest(BaseModel):
    base_url: str = Field(default="", max_length=512)
    api_key: str = Field(default="", max_length=255)
    openproject_project_identifier: str | None = Field(default=None, max_length=128)


class OpenProjectTestConnectionResponse(BaseModel):
    success: bool
    message: str
    status_code: int | None = None
