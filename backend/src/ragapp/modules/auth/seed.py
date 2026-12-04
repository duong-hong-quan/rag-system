"""Seeding initial system users, including Super Admin."""

import logging
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.core.config import get_settings
from ragapp.modules.auth.models import User
from ragapp.modules.auth.repository import UserRepository
from ragapp.modules.auth.security import hash_password

logger = logging.getLogger(__name__)

DEFAULT_SUPERADMIN_USERNAME = "superadmin"
DEFAULT_SUPERADMIN_EMAIL = "superadmin@tgl-sol.com"


async def ensure_superadmin_seeded(session: AsyncSession) -> User | None:
    """Creates the local superadmin on first use, if RAGAPP_SUPERADMIN_PASSWORD is set."""
    repo = UserRepository(session)
    existing = await repo.get_by_username_or_email(DEFAULT_SUPERADMIN_USERNAME)
    if existing:
        return existing

    password = get_settings().superadmin_password
    if not password:
        logger.warning("No superadmin account and RAGAPP_SUPERADMIN_PASSWORD is unset; not creating one.")
        return None

    logger.info("Default superadmin not found. Seeding superadmin account: %s", DEFAULT_SUPERADMIN_USERNAME)
    superadmin = User(
        email=DEFAULT_SUPERADMIN_EMAIL,
        username=DEFAULT_SUPERADMIN_USERNAME,
        name="Super Administrator",
        password_hash=hash_password(password),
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
