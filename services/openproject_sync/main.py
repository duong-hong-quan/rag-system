"""Standalone OpenProject Synchronization Microservice.

Runs on an authorized IP/host with whitelisted access to OpenProject.
Exposes REST endpoints for the main web application to fetch Work Packages & Members.
"""

import hashlib
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from formatter import (
    format_project_summary_to_markdown,
    format_work_package_to_markdown,
)
from openproject_client import (
    OpenProjectClient,
    parse_member_name_and_department,
    sanitize_to_ascii_email,
)
from schemas import (
    OpenProjectConfigRequest,
    OpenProjectTestRequest,
    OpenProjectTestResponse,
    ProjectMemberItem,
    ProjectMembersFetchResponse,
    SyncFetchAllResponse,
    WorkPackageItem,
    WorkPackagesFetchResponse,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("openproject_sync_service")


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("OpenProject Sync Microservice started successfully.")
    yield
    logger.info("OpenProject Sync Microservice shutting down.")


app = FastAPI(
    title="OpenProject Sync Microservice",
    description="Standalone microservice for synchronizing OpenProject data on permitted IP",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", tags=["health"])
async def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "openproject-sync-worker"}


@app.post("/api/v1/test-connection", response_model=OpenProjectTestResponse, tags=["openproject"])
async def test_connection(req: OpenProjectTestRequest) -> OpenProjectTestResponse:
    """Tests connectivity to OpenProject from this machine's authorized IP."""
    client = OpenProjectClient(base_url=req.base_url.strip(), api_key=req.api_key.strip())
    success, msg, code = await client.test_connection(
        project_identifier=req.openproject_project_identifier.strip()
        if req.openproject_project_identifier
        else None
    )
    return OpenProjectTestResponse(
        success=success,
        message=msg,
        status_code=code or 200 if success else code or 500,
    )


@app.post("/api/v1/work-packages", response_model=WorkPackagesFetchResponse, tags=["openproject"])
async def fetch_work_packages(req: OpenProjectConfigRequest) -> WorkPackagesFetchResponse:
    """Fetches all work packages and activity comments from OpenProject using this machine's IP.

    Returns formatted Markdown representations with content hashes.
    """
    client = OpenProjectClient(base_url=req.base_url.strip(), api_key=req.api_key.strip())
    raw_wps = await client.fetch_work_packages(req.openproject_project_identifier.strip())

    items: list[WorkPackageItem] = []
    for wp in raw_wps:
        wp_id = wp.get("id")
        if not wp_id:
            continue
        comments = wp.get("comments") or []
        md = format_work_package_to_markdown(wp, comments)
        content_hash = hashlib.sha256(md.encode("utf-8")).hexdigest()

        items.append(
            WorkPackageItem(
                id=int(wp_id),
                subject=wp.get("subject", f"Ticket #{wp_id}"),
                markdown_content=md,
                content_hash=content_hash,
                comments_count=len(comments),
                updated_at=wp.get("updated_at"),
                raw=wp,
            )
        )

    # If there are work packages, also generate and append the Project Master Summary
    if raw_wps:
        summary_md = format_project_summary_to_markdown(
            raw_wps, project_identifier=req.openproject_project_identifier.strip()
        )
        summary_hash = hashlib.sha256(summary_md.encode("utf-8")).hexdigest()
        items.append(
            WorkPackageItem(
                id=0,  # 0 indicates summary
                subject=f"Project Master Summary ({req.openproject_project_identifier})",
                markdown_content=summary_md,
                content_hash=summary_hash,
                comments_count=0,
                updated_at=None,
            )
        )

    return WorkPackagesFetchResponse(
        success=True,
        total=len(items),
        work_packages=items,
    )


@app.post("/api/v1/members", response_model=ProjectMembersFetchResponse, tags=["openproject"])
async def fetch_members(req: OpenProjectConfigRequest) -> ProjectMembersFetchResponse:
    """Fetches members, departments, and roles from OpenProject using this machine's IP."""
    client = OpenProjectClient(base_url=req.base_url.strip(), api_key=req.api_key.strip())
    raw_members = await client.fetch_project_members(req.openproject_project_identifier.strip())

    items: list[ProjectMemberItem] = []
    for m in raw_members:
        name = m.get("name", "Unknown Member")
        email = m.get("email")
        if not email or "@" not in email:
            email = sanitize_to_ascii_email(name)

        role = m.get("role", "Member")
        clean_name, dept = parse_member_name_and_department(name)
        if not clean_name:
            clean_name = name

        # Map department to recommended access tags
        tags: list[str] = ["internal"]
        dept_lower = dept.lower()
        if "quality" in dept_lower or "qc" in dept_lower or "qa" in dept_lower:
            tags.append("tier1")
        if "cloud" in dept_lower or "devops" in dept_lower or "admin" in role.lower():
            tags.append("confidential")

        items.append(
            ProjectMemberItem(
                name=clean_name,
                email=email,
                department=dept,
                role=role,
                access_tags=tags,
            )
        )

    return ProjectMembersFetchResponse(
        success=True,
        total=len(items),
        members=items,
    )


@app.post("/api/v1/fetch-all", response_model=SyncFetchAllResponse, tags=["openproject"])
async def fetch_all(req: OpenProjectConfigRequest) -> SyncFetchAllResponse:
    """Fetches both work packages (tickets) and members in a single optimized roundtrip."""
    client = OpenProjectClient(base_url=req.base_url.strip(), api_key=req.api_key.strip())

    # 1. Fetch work packages
    raw_wps = await client.fetch_work_packages(req.openproject_project_identifier.strip())
    wp_items: list[WorkPackageItem] = []
    for wp in raw_wps:
        wp_id = wp.get("id")
        if not wp_id:
            continue
        comments = wp.get("comments") or []
        md = format_work_package_to_markdown(wp, comments)
        content_hash = hashlib.sha256(md.encode("utf-8")).hexdigest()

        wp_items.append(
            WorkPackageItem(
                id=int(wp_id),
                subject=wp.get("subject", f"Ticket #{wp_id}"),
                markdown_content=md,
                content_hash=content_hash,
                comments_count=len(comments),
                updated_at=wp.get("updated_at"),
            )
        )

    if raw_wps:
        summary_md = format_project_summary_to_markdown(
            raw_wps, project_identifier=req.openproject_project_identifier.strip()
        )
        summary_hash = hashlib.sha256(summary_md.encode("utf-8")).hexdigest()
        wp_items.append(
            WorkPackageItem(
                id=0,
                subject=f"Project Master Summary ({req.openproject_project_identifier})",
                markdown_content=summary_md,
                content_hash=summary_hash,
                comments_count=0,
                updated_at=None,
            )
        )

    # 2. Fetch members
    raw_members = await client.fetch_project_members(req.openproject_project_identifier.strip())
    member_items: list[ProjectMemberItem] = []
    for m in raw_members:
        name = m.get("name", "Unknown Member")
        email = m.get("email")
        if not email or "@" not in email:
            email = sanitize_to_ascii_email(name)

        role = m.get("role", "Member")
        clean_name, dept = parse_member_name_and_department(name)
        if not clean_name:
            clean_name = name

        tags: list[str] = ["internal"]
        dept_lower = dept.lower()
        if "quality" in dept_lower or "qc" in dept_lower or "qa" in dept_lower:
            tags.append("tier1")
        if "cloud" in dept_lower or "devops" in dept_lower or "admin" in role.lower():
            tags.append("confidential")

        member_items.append(
            ProjectMemberItem(
                name=clean_name,
                email=email,
                department=dept,
                role=role,
                access_tags=tags,
            )
        )

    return SyncFetchAllResponse(
        success=True,
        total_work_packages=len(wp_items),
        total_members=len(member_items),
        work_packages=wp_items,
        members=member_items,
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8001, reload=True)
