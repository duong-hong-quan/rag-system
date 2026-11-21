"""Resize chunks.embedding to the configured model dimension and switch IVFFlat -> HNSW.

* The dimension follows `RAGAPP_EMBEDDING_DIM` (1024 for bge-m3). Vectors of another
  dimension cannot be cast, so they are set to NULL and the column becomes nullable;
  dense search skips NULL rows until `scripts/reindex_from_minio.py` re-embeds them.
* IVFFlat was built with lists=100 on a near-empty table: with the default probes=1 an
  index scan returned 1 of 50 requested neighbours. HNSW needs no training and, with
  `hnsw.iterative_scan`, stays complete under project/access-tag filters.

Revision ID: 0018_embedding_dim_hnsw
Revises: 0017_refresh_tokens_table
"""

from collections.abc import Sequence

from alembic import op

from ragapp.core.config import get_settings

revision: str = "0018_embedding_dim_hnsw"
down_revision: str | None = "0017_refresh_tokens_table"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_LEGACY_DIM = 384


def _resize(dim: int) -> None:
    op.execute(
        f"ALTER TABLE chunks ALTER COLUMN embedding TYPE vector({dim}) "
        f"USING CASE WHEN vector_dims(embedding) = {dim} THEN embedding::vector({dim}) END"
    )


def upgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_chunks_embedding_cosine")
    op.alter_column("chunks", "embedding", nullable=True)
    _resize(get_settings().embedding_dim)
    op.execute(
        "CREATE INDEX ix_chunks_embedding_hnsw ON chunks "
        "USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_chunks_embedding_hnsw")
    _resize(_LEGACY_DIM)
    # Left nullable: rows emptied by a dimension change cannot be restored without re-embedding.
    op.execute(
        "CREATE INDEX ix_chunks_embedding_cosine ON chunks "
        "USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100)"
    )
