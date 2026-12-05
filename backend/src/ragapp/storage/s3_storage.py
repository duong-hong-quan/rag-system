"""S3-compatible object storage for original uploaded files (MinIO locally,
any real S3-compatible endpoint in production — same client either way,
just different `s3_endpoint_url`/credentials in settings). Postgres only
ever stores the object key; bytes live here so "view file"/"download file"
don't round-trip large blobs through the app DB.

boto3 is synchronous, so every call site awaits these methods via
`asyncio.to_thread` rather than blocking the event loop directly.
"""

import logging
from functools import lru_cache
from typing import Any, Literal

import boto3
from botocore.exceptions import ClientError

from ragapp.core.config import get_settings

logger = logging.getLogger(__name__)


class S3Storage:
    def __init__(self) -> None:
        settings = get_settings()
        self._bucket = settings.s3_bucket
        self._client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            aws_access_key_id=settings.s3_access_key_id,
            aws_secret_access_key=settings.s3_secret_access_key,
            region_name=settings.s3_region,
        )
        # Separate client only when the public endpoint actually differs
        # (docker-compose: backend uses "minio:9000", browser needs
        # "localhost:9000") — same credentials, just a different signed host.
        public_url = settings.s3_public_endpoint_url
        if public_url and public_url != settings.s3_endpoint_url:
            self._presign_client = boto3.client(
                "s3",
                endpoint_url=settings.s3_public_endpoint_url,
                aws_access_key_id=settings.s3_access_key_id,
                aws_secret_access_key=settings.s3_secret_access_key,
                region_name=settings.s3_region,
            )
        else:
            self._presign_client = self._client
        self._ensure_bucket()

    def _ensure_bucket(self) -> None:
        try:
            self._client.head_bucket(Bucket=self._bucket)
        except ClientError:
            self._client.create_bucket(Bucket=self._bucket)

    def upload(self, key: str, data: bytes, content_type: str) -> None:
        self._client.put_object(Bucket=self._bucket, Key=key, Body=data, ContentType=content_type)

    def delete_object(self, key: str) -> None:
        try:
            self._client.delete_object(Bucket=self._bucket, Key=key)
        except Exception:
            logger.warning("Could not delete an object from storage", exc_info=True)

    def object_exists(self, key: str) -> bool:
        """Checks if an object exists in the S3 bucket without fetching its body."""
        try:
            self._client.head_object(Bucket=self._bucket, Key=key)
            return True
        except ClientError:
            return False
        except Exception:
            return False

    def get_object(self, key: str) -> tuple[Any, str | None]:
        """Fetches object body stream and Content-Type directly from storage."""
        resp = self._client.get_object(Bucket=self._bucket, Key=key)
        return resp["Body"], resp.get("ContentType")

    def presigned_url(
        self,
        key: str,
        filename: str,
        disposition: Literal["inline", "attachment"] = "attachment",
        expires_in: int = 300,
    ) -> str:
        """Time-limited GET URL — the browser talks to S3/MinIO directly for
        the actual bytes, the app just vouches for who's allowed to ask."""
        return self._presign_client.generate_presigned_url(
            "get_object",
            Params={
                "Bucket": self._bucket,
                "Key": key,
                "ResponseContentDisposition": f'{disposition}; filename="{filename}"',
            },
            ExpiresIn=expires_in,
        )


@lru_cache
def get_storage() -> S3Storage:
    return S3Storage()
