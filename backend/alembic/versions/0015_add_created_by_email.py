"""Add created_by_email column to projects table.

Revision ID: 0015_add_created_by_email
Revises: 0014_resource_policies
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015_add_created_by_email"
down_revision: str | None = "0014_resource_policies"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column("created_by_email", sa.String(length=255), nullable=True),
    )
    op.create_index("ix_projects_created_by_email", "projects", ["created_by_email"])


def downgrade() -> None:
    op.drop_index("ix_projects_created_by_email", table_name="projects")
    op.drop_column("projects", "created_by_email")
