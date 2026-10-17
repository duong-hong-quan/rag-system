"""Seeding initial system users, including Super Admin."""

import logging
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.auth.models import User
from ragapp.modules.auth.repository import UserRepository
from ragapp.modules.auth.security import hash_password

logger = logging.getLogger(__name__)

DEFAULT_SUPERADMIN_USERNAME = "superadmin"
DEFAULT_SUPERADMIN_EMAIL = "superadmin@tgl-sol.com"
DEFAULT_SUPERADMIN_PASSWORD = "123456aA@"


async def ensure_superadmin_seeded(session: AsyncSession) -> User | None:
    """Ensures that the default superadmin user exists in the database with active status."""
    repo = UserRepository(session)
    existing = await repo.get_by_username_or_email(DEFAULT_SUPERADMIN_USERNAME)
    if existing:
        return existing

    logger.info("Default superadmin not found. Seeding superadmin account: %s", DEFAULT_SUPERADMIN_USERNAME)
    superadmin = User(
        email=DEFAULT_SUPERADMIN_EMAIL,
        username=DEFAULT_SUPERADMIN_USERNAME,
        name="Super Administrator",
        password_hash=hash_password(DEFAULT_SUPERADMIN_PASSWORD),
        auth_provider="local",
        system_role="Super Admin",
        approval_status="approved",
        approved_by="system",
        approved_at=datetime.now(UTC),
        department="IT & Security",
        domain="tgl-sol.com",
    )
    user = await repo.create(superadmin)
    await session.commit()
    logger.info("Successfully seeded superadmin account.")
    return user
