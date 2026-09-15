"""Add wireguard_conf column to openproject_configs table.

Revision ID: 0007_openproject_wireguard_conf
Revises: 0006_project_members
Create Date: 2026-09-14
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007_openproject_wireguard_conf"
down_revision: str | None = "0006_project_members"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "openproject_configs",
        sa.Column("wireguard_conf", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("openproject_configs", "wireguard_conf")
