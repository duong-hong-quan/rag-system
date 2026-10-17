"""Add dynamic security roles, actions, policies, and role_policies tables.

Revision ID: 0014_resource_policies
Revises: 0013_system_settings
"""

from collections.abc import Sequence
import json
import uuid

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0014_resource_policies"
down_revision: str | None = "0013_system_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. security_roles
    op.create_table(
        "security_roles",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(50), nullable=False, unique=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("scope", sa.String(20), nullable=False, server_default="project"),
        sa.Column("is_system_reserved", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("description", sa.String(500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )
    op.create_index("idx_security_roles_code", "security_roles", ["code"])
    op.create_index("idx_security_roles_scope", "security_roles", ["scope"])

    # 2. security_actions
    op.create_table(
        "security_actions",
        sa.Column("code", sa.String(100), primary_key=True),
        sa.Column("category", sa.String(50), nullable=False),
        sa.Column("name", sa.String(150), nullable=False),
        sa.Column("description", sa.String(500), nullable=True),
    )
    op.create_index("idx_security_actions_category", "security_actions", ["category"])

    # 3. security_policies
    op.create_table(
        "security_policies",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(150), nullable=False, unique=True),
        sa.Column("description", sa.String(500), nullable=True),
        sa.Column("effect", sa.String(10), nullable=False, server_default="ALLOW"),
        sa.Column("actions", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("resources", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("conditions", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )

    # 4. security_role_policies
    op.create_table(
        "security_role_policies",
        sa.Column(
            "role_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("security_roles.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "policy_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("security_policies.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )

    # --- SEED INITIAL ACTIONS ---
    actions_data = [
        # Project
        ("project:create", "project", "Tạo dự án mới", "Quyền khởi tạo không gian tri thức dự án"),
        ("project:read", "project", "Xem thông tin dự án", "Truy cập thông tin tổng quan của dự án"),
        ("project:update", "project", "Cập nhật dự án", "Sửa tên, mô tả và cài đặt dự án"),
        ("project:delete", "project", "Xóa dự án", "Xóa vĩnh viễn dự án và dữ liệu liên quan"),
        # Document
        ("document:read", "document", "Xem & Đọc tài liệu", "Xem danh sách và đọc nội dung tài liệu trong dự án"),
        ("document:create", "document", "Tải lên tài liệu", "Upload tài liệu mới và kích hoạt Ingest"),
        ("document:reindex", "document", "Đánh chỉ mục lại (Reindex)", "Chạy lại embedding và index cho tài liệu"),
        ("document:delete", "document", "Xóa tài liệu", "Xóa tài liệu và các chunk embedding"),
        # Member
        ("member:read", "member", "Xem danh sách thành viên", "Xem thông tin nhân sự trong dự án"),
        ("member:invite", "member", "Thêm/mời thành viên", "Thêm người dùng vào dự án và phân vai trò"),
        ("member:update_role", "member", "Chỉnh sửa vai trò thành viên", "Thay đổi quyền hạn thành viên trong dự án"),
        ("member:remove", "member", "Xóa thành viên khỏi dự án", "Thu hồi quyền truy cập dự án của thành viên"),
        # RAG Chat
        ("rag:query", "rag", "Hỏi đáp RAG", "Gửi câu hỏi và nhận câu trả lời kèm trích dẫn"),
        ("rag:export", "rag", "Xuất lịch sử chat", "Xuất toàn bộ hội thoại và trích dẫn tài liệu"),
        # OpenProject
        ("openproject:config", "openproject", "Cấu hình OpenProject", "Cài đặt URL, WireGuard VPN và API Token"),
        ("openproject:sync", "openproject", "Đồng bộ OpenProject", "Kích hoạt đồng bộ tài liệu và tác vụ từ OpenProject"),
        # System
        ("system:user_approve", "system", "Phê duyệt người dùng", "Duyệt hoặc từ chối tài khoản Google mới đăng nhập"),
        ("system:user_manage", "system", "Quản trị tài khoản người dùng", "Khóa, mở khóa, đổi vai trò người dùng hệ thống"),
        ("system:settings_edit", "system", "Cấu hình hệ thống", "Sửa logo, tiêu đề, tên miền cho phép truy cập"),
        ("system:audit_read", "system", "Xem nhật ký kiểm toán", "Xem lịch sử thao tác nhạy cảm toàn hệ thống"),
        ("system:policy_manage", "system", "Quản trị chính sách & Phân quyền", "Điều chỉnh ma trận phân quyền và vai trò"),
    ]

    for code, category, name, desc in actions_data:
        op.execute(
            sa.text(
                "INSERT INTO security_actions (code, category, name, description) "
                "VALUES (:code, :cat, :name, :desc) ON CONFLICT (code) DO NOTHING"
            ).bindparams(code=code, cat=category, name=name, desc=desc)
        )

    # --- SEED INITIAL ROLES ---
    roles_data = [
        # System roles
        (str(uuid.UUID("00000000-0000-0000-0000-000000000001")), "super_admin", "Super Admin", "system", True, "Quản trị viên tối cao toàn hệ thống"),
        (str(uuid.UUID("00000000-0000-0000-0000-000000000002")), "system_admin", "Admin", "system", True, "Quản trị viên hệ thống"),
        (str(uuid.UUID("00000000-0000-0000-0000-000000000003")), "system_member", "Member", "system", True, "Thành viên tiêu chuẩn"),
        (str(uuid.UUID("00000000-0000-0000-0000-000000000004")), "system_viewer", "Viewer", "system", True, "Người dùng chỉ đọc"),
        # Project roles
        (str(uuid.UUID("00000000-0000-0000-0000-000000000011")), "owner", "Owner", "project", True, "Chủ sở hữu dự án"),
        (str(uuid.UUID("00000000-0000-0000-0000-000000000012")), "project_admin", "Project Admin", "project", True, "Quản trị viên dự án"),
        (str(uuid.UUID("00000000-0000-0000-0000-000000000013")), "editor", "Editor / Developer", "project", True, "Biên tập viên / Nhà phát triển"),
        (str(uuid.UUID("00000000-0000-0000-0000-000000000014")), "project_viewer", "Viewer", "project", True, "Người xem trong dự án"),
    ]

    for rid, code, name, scope, reserved, desc in roles_data:
        op.execute(
            sa.text(
                "INSERT INTO security_roles (id, code, name, scope, is_system_reserved, description) "
                "VALUES (CAST(:id AS uuid), :code, :name, :scope, :res, :desc) ON CONFLICT (code) DO NOTHING"
            ).bindparams(id=rid, code=code, name=name, scope=scope, res=reserved, desc=desc)
        )

    # --- SEED INITIAL POLICIES & MAPPINGS ---
    # Map each role to its default allowed actions
    role_permissions = {
        "super_admin": [
            "project:create", "project:read", "project:update", "project:delete",
            "document:read", "document:create", "document:reindex", "document:delete",
            "member:read", "member:invite", "member:update_role", "member:remove",
            "rag:query", "rag:export",
            "openproject:config", "openproject:sync",
            "system:user_approve", "system:user_manage", "system:settings_edit", "system:audit_read", "system:policy_manage"
        ],
        "system_admin": [
            "project:create", "project:read", "project:update",
            "document:read", "document:create", "document:reindex", "document:delete",
            "member:read", "member:invite", "member:update_role", "member:remove",
            "rag:query", "rag:export",
            "openproject:config", "openproject:sync",
            "system:user_approve", "system:user_manage", "system:audit_read"
        ],
        "system_member": [
            "project:read", "document:read", "rag:query"
        ],
        "system_viewer": [
            "project:read", "document:read", "rag:query"
        ],
        "owner": [
            "project:read", "project:update", "project:delete",
            "document:read", "document:create", "document:reindex", "document:delete",
            "member:read", "member:invite", "member:update_role", "member:remove",
            "rag:query", "rag:export",
            "openproject:config", "openproject:sync"
        ],
        "project_admin": [
            "project:read", "project:update",
            "document:read", "document:create", "document:reindex", "document:delete",
            "member:read", "member:invite", "member:update_role", "member:remove",
            "rag:query", "rag:export",
            "openproject:config", "openproject:sync"
        ],
        "editor": [
            "project:read",
            "document:read", "document:create", "document:reindex",
            "member:read",
            "rag:query", "rag:export"
        ],
        "project_viewer": [
            "project:read", "document:read", "member:read", "rag:query"
        ],
    }

    # For each role, create a policy and link via security_role_policies
    for r_code, actions in role_permissions.items():
        pol_id = str(uuid.uuid4())
        pol_name = f"policy_{r_code}_default"
        op.execute(
            sa.text(
                "INSERT INTO security_policies (id, name, description, effect, actions, resources) "
                "VALUES (CAST(:id AS uuid), :name, :desc, 'ALLOW', CAST(:actions AS jsonb), CAST('[\"*\"]' AS jsonb)) "
                "ON CONFLICT (name) DO NOTHING"
            ).bindparams(
                id=pol_id,
                name=pol_name,
                desc=f"Chính sách mặc định cho vai trò {r_code}",
                actions=json.dumps(actions),
            )
        )
        op.execute(
            sa.text(
                "INSERT INTO security_role_policies (role_id, policy_id) "
                "SELECT r.id, p.id FROM security_roles r, security_policies p "
                "WHERE r.code = :rcode AND p.name = :pname "
                "ON CONFLICT DO NOTHING"
            ).bindparams(rcode=r_code, pname=pol_name)
        )


def downgrade() -> None:
    op.drop_table("security_role_policies")
    op.drop_table("security_policies")
    op.drop_table("security_actions")
    op.drop_table("security_roles")
