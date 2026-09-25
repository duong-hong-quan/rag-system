"""Add GIN index for full-text search on chunks table.

Revision ID: 0009_chunks_fts_gin_index
Revises: 0008_op_sync_cascade
Create Date: 2026-09-25
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0009_chunks_fts_gin_index"
down_revision: str | None = "0008_op_sync_cascade"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_chunks_text_fts ON chunks "
        "USING gin(to_tsvector('simple', text))"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_chunks_text_fts")
