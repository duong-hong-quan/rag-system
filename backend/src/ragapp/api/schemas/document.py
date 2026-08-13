from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class DocumentVersionOut(BaseModel):
    id: str
    version_number: int
    access_tag: str
    original_filename: str
    source_format: str
    size_bytes: int
    created_at: datetime


FileDisposition = Literal["inline", "attachment"]


class FileUrlOut(BaseModel):
    url: str
    expires_in_seconds: int
