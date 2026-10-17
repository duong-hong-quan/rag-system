"""Add system_settings table for dynamic branding and access domain configuration.

Revision ID: 0013_system_settings
Revises: 0012_users_and_audit_logs
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0013_system_settings"
down_revision: str | None = "0012_users_and_audit_logs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "system_settings",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("app_title", sa.String(255), nullable=False, server_default="TGL Solutions RAG Pro"),
        sa.Column(
            "app_subtitle",
            sa.String(500),
            nullable=False,
            server_default="RAG Studio Enterprise - Hệ thống tri thức dự án thông minh",
        ),
        sa.Column("logo_url", sa.String(500), nullable=False, server_default="/logo.svg"),
        sa.Column("logo_icon_url", sa.String(500), nullable=False, server_default="/logo-icon.svg"),
        sa.Column(
            "allowed_domains",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[\"tgl-sol.com\", \"tgl-sol.net\"]'::jsonb"),
        ),
        sa.Column("support_email", sa.String(255), nullable=False, server_default="superadmin@tgl-sol.com"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_by", sa.String(255), nullable=True),
    )

    # Seed initial row id=1
    op.execute(
        sa.text(
            "INSERT INTO system_settings (id, app_title, app_subtitle, logo_url, logo_icon_url, allowed_domains, support_email) "
            "VALUES (1, 'TGL Solutions RAG Pro', 'RAG Studio Enterprise - Hệ thống tri thức dự án thông minh', '/logo.svg', '/logo-icon.svg', '[\"tgl-sol.com\", \"tgl-sol.net\"]'::jsonb, 'superadmin@tgl-sol.com') "
            "ON CONFLICT (id) DO NOTHING"
        )
    )


def downgrade() -> None:
    op.drop_table("system_settings")
