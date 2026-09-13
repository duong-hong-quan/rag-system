"""Pydantic request and response schemas for OpenProject synchronization."""

from datetime import datetime
from pydantic import BaseModel, Field


class OpenProjectConfigCreate(BaseModel):
    base_url: str = Field(min_length=1, max_length=512)
    api_key: str = Field(min_length=1, max_length=255)
    openproject_project_identifier: str = Field(min_length=1, max_length=128)
    is_active: bool = True


class OpenProjectConfigOut(BaseModel):
    id: str
    project_id: str
    base_url: str
    openproject_project_identifier: str
    is_active: bool
    last_synced_at: datetime | None = None
    created_at: datetime


class SyncTriggerResponse(BaseModel):
    status: str
    tickets_processed: int
    tickets_updated: int
    synced_at: datetime
