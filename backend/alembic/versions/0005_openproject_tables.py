"""Add OpenProject configurations and sync records tables.

Revision ID: 0005_openproject_tables
Revises: 0004_project_id_conv
Create Date: 2026-09-13
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005_openproject_tables"
down_revision: str | None = "0004_project_id_conv"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Create openproject_configs table
    op.create_table(
        "openproject_configs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column("base_url", sa.String(length=512), nullable=False),
        sa.Column("api_key", sa.String(length=255), nullable=False),
        sa.Column("openproject_project_identifier", sa.String(length=128), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_openproject_configs_project_id", "openproject_configs", ["project_id"])

    # Create openproject_sync_records table
    op.create_table(
        "openproject_sync_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("work_package_id", sa.Integer(), nullable=False),
        sa.Column(
            "document_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("documents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "latest_version_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("document_versions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column("synced_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("project_id", "work_package_id", name="uq_op_sync_project_wp"),
    )
    op.create_index("ix_openproject_sync_records_project_id", "openproject_sync_records", ["project_id"])
    op.create_index("ix_openproject_sync_records_work_package_id", "openproject_sync_records", ["work_package_id"])


def downgrade() -> None:
    op.drop_index("ix_openproject_sync_records_work_package_id", table_name="openproject_sync_records")
    op.drop_index("ix_openproject_sync_records_project_id", table_name="openproject_sync_records")
    op.drop_table("openproject_sync_records")

    op.drop_index("ix_openproject_configs_project_id", table_name="openproject_configs")
    op.drop_table("openproject_configs")
