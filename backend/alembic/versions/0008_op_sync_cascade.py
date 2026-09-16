"""Add ON DELETE CASCADE to openproject_sync_records.latest_version_id foreign key.

Revision ID: 0008_op_sync_cascade
Revises: 0007_openproject_wireguard_conf
Create Date: 2026-09-16
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0008_op_sync_cascade"
down_revision: str | None = "0007_openproject_wireguard_conf"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(
        "openproject_sync_records_latest_version_id_fkey",
        "openproject_sync_records",
        type_="foreignkey",
    )
    op.create_foreign_key(
        "openproject_sync_records_latest_version_id_fkey",
        "openproject_sync_records",
        "document_versions",
        ["latest_version_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    op.drop_constraint(
        "openproject_sync_records_latest_version_id_fkey",
        "openproject_sync_records",
        type_="foreignkey",
    )
    op.create_foreign_key(
        "openproject_sync_records_latest_version_id_fkey",
        "openproject_sync_records",
        "document_versions",
        ["latest_version_id"],
        ["id"],
    )
