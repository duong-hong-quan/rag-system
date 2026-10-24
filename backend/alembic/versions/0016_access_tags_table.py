"""Add access_tags table for dynamic database-backed tags and annotations.

Revision ID: 0016_access_tags_table
Revises: 0015_add_created_by_email
"""

from collections.abc import Sequence
import uuid

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0016_access_tags_table"
down_revision: str | None = "0015_add_created_by_email"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "access_tags",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("color", sa.String(50), nullable=False, server_default="primary"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_access_tags_name", "access_tags", ["name"])
    op.create_index("ix_access_tags_project_id", "access_tags", ["project_id"])

    # Seed initial standard tags with clear annotations
    initial_tags = [
        (
            str(uuid.uuid4()),
            "public",
            "Tài liệu và thông tin công khai toàn hệ thống. Mọi thành viên trong và ngoài dự án đều có quyền tra cứu.",
            "success",
        ),
        (
            str(uuid.uuid4()),
            "internal",
            "Tài liệu nội bộ dự án. Chỉ thành viên được cấp quyền trong dự án mới có quyền truy xuất và đối thoại RAG.",
            "primary",
        ),
        (
            str(uuid.uuid4()),
            "confidential",
            "Bảo mật cao độ. Chứa dữ liệu hợp đồng, chính sách nhạy cảm; chỉ tài khoản có thẻ bảo mật mới có quyền đọc.",
            "error",
        ),
        (
            str(uuid.uuid4()),
            "Public-General",
            "Thẻ quyền thông tin chung, chính sách công ty và tài liệu hướng dẫn sử dụng sản phẩm đại trà.",
            "success",
        ),
        (
            str(uuid.uuid4()),
            "CS-Frontline",
            "Tài liệu nghiệp vụ chuyên trách cho đội ngũ Chăm sóc khách hàng và tiếp nhận xử lý khiếu nại.",
            "primary",
        ),
        (
            str(uuid.uuid4()),
            "Billing-Tier2",
            "Dữ liệu hóa đơn, đối soát giao dịch và phê duyệt hoàn tiền cấp độ 2 thuộc phòng Tài chính - Kế toán.",
            "warning",
        ),
        (
            str(uuid.uuid4()),
            "Tech-Support",
            "Tài liệu kiến trúc hệ thống, API logs, cấu hình hạ tầng và tài liệu hướng dẫn khắc phục sự cố kỹ thuật.",
            "info",
        ),
        (
            str(uuid.uuid4()),
            "Confidential-Legal",
            "Hồ sơ pháp lý, điều khoản bảo mật khách hàng doanh nghiệp và các thỏa thuận không tiết lộ (NDA).",
            "error",
        ),
    ]

    access_tags_table = sa.table(
        "access_tags",
        sa.column("id", postgresql.UUID(as_uuid=True)),
        sa.column("project_id", postgresql.UUID(as_uuid=True)),
        sa.column("name", sa.String),
        sa.column("description", sa.Text),
        sa.column("color", sa.String),
    )

    for tag_id, name, desc, color in initial_tags:
        op.execute(
            access_tags_table.insert().values(
                id=uuid.UUID(tag_id),
                project_id=None,
                name=name,
                description=desc,
                color=color,
            )
        )


def downgrade() -> None:
    op.drop_index("ix_access_tags_project_id", table_name="access_tags")
    op.drop_index("ix_access_tags_name", table_name="access_tags")
    op.drop_table("access_tags")
