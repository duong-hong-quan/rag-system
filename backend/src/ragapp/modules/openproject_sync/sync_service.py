import asyncio
import hashlib
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.modules.identity_project.models import ProjectMember
from ragapp.modules.identity_project.repository import ProjectMemberRepository
from ragapp.modules.ingestion.chunking.fixed_window import FixedWindowChunker
from ragapp.modules.ingestion.models import DocumentVersion
from ragapp.modules.ingestion.pipeline import IngestionPipeline
from ragapp.modules.openproject_sync.formatter import (
    format_project_summary_to_markdown,
    format_work_package_to_markdown,
)
from ragapp.modules.openproject_sync.models import OpenProjectConfig, OpenProjectSyncRecord
from ragapp.modules.openproject_sync.openproject_client import (
    OpenProjectClient,
    parse_member_name_and_department,
    sanitize_to_ascii_email,
)
from ragapp.storage.s3_storage import get_storage


class OpenProjectSyncService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def sync_project_tickets(
        self,
        project_id: uuid.UUID,
        config: OpenProjectConfig,
        progress_callback: Any | None = None,
    ) -> tuple[int, int]:
        """Synchronizes OpenProject tickets for a given project.

        Returns (tickets_processed, tickets_updated).
        """
        if progress_callback:
            progress_callback(10, "Đang kết nối và tải Work Packages từ OpenProject...", 0, 0, 0)

        client = OpenProjectClient(config.base_url, config.api_key)
        work_packages = await client.fetch_work_packages(config.openproject_project_identifier)
        total_wp = len(work_packages)

        if progress_callback:
            progress_callback(
                25,
                f"Đã nạp {total_wp} Work Packages. Đang phân đoạn vector và đồng bộ...",
                0,
                0,
                total_wp,
            )

        pipeline = IngestionPipeline(self._session, FixedWindowChunker(), get_embedder())
        tickets_processed = 0
        tickets_updated = 0

        for idx, wp in enumerate(work_packages):
            wp_id = wp.get("id")
            if not wp_id:
                continue

            tickets_processed += 1
            comments = wp.get("comments")
            if wp.get("markdown_content"):
                markdown_content = wp["markdown_content"]
            else:
                markdown_content = format_work_package_to_markdown(wp, comments)
            file_bytes = markdown_content.encode("utf-8")
            content_hash = hashlib.sha256(file_bytes).hexdigest()

            # Check existing sync record
            stmt = select(OpenProjectSyncRecord).where(
                OpenProjectSyncRecord.project_id == project_id,
                OpenProjectSyncRecord.work_package_id == int(wp_id),
            )
            result = await self._session.execute(stmt)
            record = result.scalar_one_or_none()

            filename = f"openproject_ticket_{wp_id}.md"

            if record is not None:
                # Check if physical file exists in storage
                file_in_storage = False
                v_obj: DocumentVersion | None = None
                if record.latest_version_id:
                    v_stmt = select(DocumentVersion).where(
                        DocumentVersion.id == record.latest_version_id
                    )
                    v_res = await self._session.execute(v_stmt)
                    v_obj = v_res.scalar_one_or_none()
                    if v_obj and v_obj.storage_key:
                        file_in_storage = await asyncio.to_thread(
                            get_storage().object_exists, v_obj.storage_key
                        )

                # Idempotency check: if content_hash has not changed AND file exists in S3, skip
                if record.content_hash == content_hash and file_in_storage:
                    if progress_callback:
                        pct = 25 + int((idx + 1) / max(total_wp, 1) * 55)
                        progress_callback(
                            pct,
                            f"Kiểm tra ticket #{wp_id} ({idx + 1}/{total_wp}): không đổi.",
                            tickets_processed,
                            tickets_updated,
                            total_wp,
                        )
                    continue

                # If content_hash matched but file is missing in S3 -> self-heal physical file
                if record.content_hash == content_hash and not file_in_storage and v_obj and v_obj.storage_key:
                    await asyncio.to_thread(
                        get_storage().upload, v_obj.storage_key, file_bytes, "text/markdown"
                    )
                    await pipeline.reindex_version(v_obj)
                    tickets_updated += 1
                    if progress_callback:
                        pct = 25 + int((idx + 1) / max(total_wp, 1) * 55)
                        progress_callback(
                            pct,
                            f"Khôi phục tệp ticket #{wp_id} vào MinIO và đánh chỉ mục lại ({idx + 1}/{total_wp})...",
                            tickets_processed,
                            tickets_updated,
                            total_wp,
                        )
                    continue

                # Content changed -> append a new DocumentVersion to the existing Document
                version = await pipeline.ingest(
                    project_id=project_id,
                    filename=filename,
                    file_bytes=file_bytes,
                    access_tag="internal",
                    document_id=record.document_id,
                )
                record.latest_version_id = version.id
                record.content_hash = content_hash
                record.synced_at = datetime.now(UTC)
                tickets_updated += 1
            else:
                # New ticket -> create a new Document in the project
                version = await pipeline.ingest(
                    project_id=project_id,
                    filename=filename,
                    file_bytes=file_bytes,
                    access_tag="internal",
                    document_id=None,
                )
                new_record = OpenProjectSyncRecord(
                    id=uuid.uuid4(),
                    project_id=project_id,
                    work_package_id=int(wp_id),
                    document_id=version.document_id,
                    latest_version_id=version.id,
                    content_hash=content_hash,
                    synced_at=datetime.now(UTC),
                )
                self._session.add(new_record)
                tickets_updated += 1

            if progress_callback:
                pct = 25 + int((idx + 1) / max(total_wp, 1) * 55)
                progress_callback(
                    pct,
                    f"Đã xử lý ticket #{wp_id} ({idx + 1}/{total_wp})...",
                    tickets_processed,
                    tickets_updated,
                    total_wp,
                )

        # Master Summary Document Generation for Parent Document / Summary Indexing
        if work_packages:
            summary_markdown = format_project_summary_to_markdown(
                work_packages, config.openproject_project_identifier
            )
            summary_bytes = summary_markdown.encode("utf-8")
            summary_hash = hashlib.sha256(summary_bytes).hexdigest()
            summary_filename = (
                f"openproject_project_summary_{config.openproject_project_identifier}.md"
            )

            # Reserved work_package_id = 0 for Master Summary Record
            stmt = select(OpenProjectSyncRecord).where(
                OpenProjectSyncRecord.project_id == project_id,
                OpenProjectSyncRecord.work_package_id == 0,
            )
            result = await self._session.execute(stmt)
            summary_record = result.scalar_one_or_none()

            if summary_record is not None:
                summary_in_storage = False
                s_version: DocumentVersion | None = None
                if summary_record.latest_version_id:
                    s_stmt = select(DocumentVersion).where(
                        DocumentVersion.id == summary_record.latest_version_id
                    )
                    s_res = await self._session.execute(s_stmt)
                    s_version = s_res.scalar_one_or_none()
                    if s_version and s_version.storage_key:
                        summary_in_storage = await asyncio.to_thread(
                            get_storage().object_exists, s_version.storage_key
                        )

                if summary_record.content_hash != summary_hash or not summary_in_storage:
                    if (
                        summary_record.content_hash == summary_hash
                        and not summary_in_storage
                        and s_version
                        and s_version.storage_key
                    ):
                        await asyncio.to_thread(
                            get_storage().upload,
                            s_version.storage_key,
                            summary_bytes,
                            "text/markdown",
                        )
                        await pipeline.reindex_version(s_version)
                    else:
                        version = await pipeline.ingest(
                            project_id=project_id,
                            filename=summary_filename,
                            file_bytes=summary_bytes,
                            access_tag="internal",
                            document_id=summary_record.document_id,
                        )
                        summary_record.latest_version_id = version.id
                        summary_record.content_hash = summary_hash
                        summary_record.synced_at = datetime.now(UTC)
            else:
                version = await pipeline.ingest(
                    project_id=project_id,
                    filename=summary_filename,
                    file_bytes=summary_bytes,
                    access_tag="internal",
                    document_id=None,
                )
                new_summary_record = OpenProjectSyncRecord(
                    id=uuid.uuid4(),
                    project_id=project_id,
                    work_package_id=0,
                    document_id=version.document_id,
                    latest_version_id=version.id,
                    content_hash=summary_hash,
                    synced_at=datetime.now(UTC),
                )
                self._session.add(new_summary_record)

        # Synchronize authentic users & members from OpenProject to project_members table
        if progress_callback:
            progress_callback(
                92,
                "Đang đồng bộ vai trò thành viên và tài khoản OpenProject...",
                tickets_processed,
                tickets_updated,
                total_wp,
            )
        try:
            await self.sync_project_members(project_id, config, work_packages=work_packages)
        except Exception as member_sync_err:
            print(f"[OpenProjectSyncService] Error mapping members: {member_sync_err}")

        config.last_synced_at = datetime.now(UTC)
        await self._session.commit()

        return tickets_processed, tickets_updated

    async def sync_project_members(
        self,
        project_id: uuid.UUID,
        config: OpenProjectConfig,
        work_packages: list[dict[str, Any]] | None = None,
    ) -> list[ProjectMember]:
        """Synchronizes authentic users, roles, departments, and real corporate emails from OpenProject."""
        client = OpenProjectClient(base_url=config.base_url, api_key=config.api_key)
        member_repo = ProjectMemberRepository(self._session)
        existing_members = await member_repo.list_by_project(project_id)
        existing_by_name = {m.name.strip().lower(): m for m in existing_members}
        existing_by_email = {m.email.strip().lower(): m for m in existing_members}

        # 1. Clean up any existing corrupted rows in the database
        for m in existing_members:
            if m.role in ("Bug", "Task", "Feature"):
                m.role = "Developer"
            clean_name, extracted_dept = parse_member_name_and_department(m.name)
            if clean_name != m.name:
                m.name = clean_name
                if m.department in ("Engineering", "", None):
                    m.department = extracted_dept
            if (
                any(ord(c) > 127 for c in m.email)
                or m.email.endswith("@openproject.internal")
                or m.email.startswith(("department.", "unit.", "center.", "dept."))
            ):
                m.email = sanitize_to_ascii_email(m.name, domain="tgl-sol.com")
            existing_by_name[m.name.strip().lower()] = m
            existing_by_email[m.email.strip().lower()] = m

        # 2. Fetch authentic project members directly from OpenProject API
        op_members = await client.fetch_project_members(config.openproject_project_identifier)
        for mem_info in op_members:
            name = mem_info["name"].strip()
            email = mem_info["email"].strip().lower()
            role = mem_info.get("role", "Member")
            department = mem_info.get("department", "Engineering")
            is_authentic = mem_info.get("is_authentic_email", False)

            matched_member = existing_by_name.get(name.lower()) or existing_by_email.get(email)
            if matched_member:
                matched_member.name = name
                matched_member.role = role
                if matched_member.department in ("Engineering", "", None) and department != "Engineering":
                    matched_member.department = department

                # If this member has an authentic corporate email from OpenProject, always update it
                if is_authentic:
                    matched_member.email = email
                elif (
                    any(ord(c) > 127 for c in matched_member.email)
                    or matched_member.email.endswith("@openproject.internal")
                    or matched_member.email.startswith(("department.", "unit.", "center.", "dept."))
                ):
                    matched_member.email = email
                existing_by_email[matched_member.email.strip().lower()] = matched_member
                continue

            new_member = ProjectMember(
                project_id=project_id,
                name=name,
                email=email,
                role=role,
                department=department,
                tags=["internal", "openproject"],
                status="active",
            )
            await member_repo.add(new_member)
            existing_by_name[name.lower()] = new_member
            existing_by_email[email] = new_member

        # 3. Always also discover and sync contributors from work packages (assignees, authors, commenters)
        if work_packages:
            for wp in work_packages:
                candidates: list[tuple[str, str]] = []
                assignee = str(wp.get("assignee") or "").strip()
                if assignee and assignee.lower() not in ("unassigned", "anonymous", "system", "n/a", "none", "unknown"):
                    candidates.append((assignee, "Developer"))
                author = str(wp.get("author") or "").strip()
                if author and author.lower() not in ("unassigned", "anonymous", "system", "n/a", "none", "unknown"):
                    candidates.append((author, "Developer"))
                for comment in wp.get("comments") or []:
                    c_author = str(comment.get("author") or "").strip()
                    if c_author and c_author.lower() not in ("unassigned", "anonymous", "system", "n/a", "none", "unknown"):
                        candidates.append((c_author, "Member"))

                for cand_raw_name, default_role in candidates:
                    cand_name, cand_dept = parse_member_name_and_department(cand_raw_name)
                    cand_email = sanitize_to_ascii_email(cand_name, domain="tgl-sol.com")
                    matched = (
                        existing_by_name.get(cand_name.lower())
                        or existing_by_name.get(cand_raw_name.lower())
                        or existing_by_email.get(cand_email)
                    )
                    if not matched:
                        new_m = ProjectMember(
                            project_id=project_id,
                            name=cand_name,
                            email=cand_email,
                            role=default_role,
                            department=cand_dept,
                            tags=["internal", "openproject"],
                            status="active",
                        )
                        await member_repo.add(new_m)
                        existing_by_name[cand_name.lower()] = new_m
                        existing_by_email[cand_email] = new_m

        await self._session.flush()
        return await member_repo.list_by_project(project_id)

