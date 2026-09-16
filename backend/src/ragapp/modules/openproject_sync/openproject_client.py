"""OpenProject REST API v3 async client with full pagination and activities parser."""

import re
from typing import Any
import unicodedata
import uuid
import httpx


def sanitize_to_ascii_email(name: str, domain: str = "tgl-sol.com") -> str:
    """Converts a user full name (including Vietnamese diacritics) into a clean, standard ASCII corporate email."""
    normalized = unicodedata.normalize("NFD", name)
    ascii_name = "".join(c for c in normalized if unicodedata.category(c) != "Mn")
    ascii_name = ascii_name.replace("đ", "d").replace("Đ", "D")
    cleaned = re.sub(r"[^a-zA-Z0-9\s\.]", "", ascii_name).strip().lower()
    parts = [p for p in cleaned.split() if p]
    if not parts:
        return f"member.{uuid.uuid4().hex[:6]}@{domain}"
    if len(parts) == 1:
        slug = parts[0]
    else:
        slug = f"{parts[-1]}.{parts[0]}"
    return f"{slug}@{domain}"


class OpenProjectClient:
    def __init__(self, base_url: str, api_key: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        # OpenProject API v3 uses Basic auth with username 'apikey' and the API token as password
        self.auth = ("apikey", api_key)
        self.headers = {"Accept": "application/hal+json"}

    async def fetch_work_packages(
        self, project_identifier: str
    ) -> list[dict[str, Any]]:
        """Fetches all work packages (tickets) for a given OpenProject project,

        handling pagination automatically to fetch 100% of work packages.
        """
        if self.api_key == "mock" or self.base_url.startswith("mock"):
            return self._generate_mock_work_packages(project_identifier)

        all_work_packages: list[dict[str, Any]] = []
        page_size = 100
        offset = 1
        last_response: httpx.Response | None = None

        async with httpx.AsyncClient(timeout=30.0, verify=False, follow_redirects=True) as client:
            try:
                while True:
                    url = (
                        f"{self.base_url}/api/v3/projects/{project_identifier}/work_packages"
                        f"?offset={offset}&pageSize={page_size}"
                    )
                    response = await client.get(url, auth=self.auth, headers=self.headers)
                    last_response = response
                    if response.status_code != 200:
                        break

                    data = response.json()
                    elements = data.get("_embedded", {}).get("elements", [])
                    if not elements:
                        break

                    for elem in elements:
                        parsed = self._parse_work_package_hal(elem)
                        # Fetch activities/comments for each work package
                        wp_id = parsed.get("id")
                        if wp_id:
                            comments = await self._fetch_work_package_activities(client, wp_id)
                            parsed["comments"] = comments
                        all_work_packages.append(parsed)

                    total = data.get("total", 0)
                    if len(all_work_packages) >= total:
                        break

                    # Check if HAL next link exists
                    next_link = data.get("_links", {}).get("next")
                    if not next_link:
                        break

                    offset += 1

                if not all_work_packages:
                    if last_response is not None:
                        if last_response.status_code == 404:
                            raise ValueError(f"Không tìm thấy dự án OpenProject '{project_identifier}' (HTTP 404).")
                        if last_response.status_code in (401, 403):
                            raise ValueError(f"Xác thực OpenProject API token thất bại (HTTP {last_response.status_code}).")
                        if last_response.status_code != 200:
                            raise ValueError(f"OpenProject trả về lỗi HTTP {last_response.status_code}: {last_response.text[:200]}")
                    return []

                return all_work_packages

            except Exception as exc:
                if isinstance(exc, ValueError):
                    raise
                err_str = str(exc).strip() or exc.__class__.__name__
                raise ConnectionError(
                    f"Không thể kết nối đến máy chủ OpenProject ({self.base_url}): {err_str}. "
                    f"Vui lòng kiểm tra WireGuard VPN hoặc kết nối mạng nội bộ."
                ) from exc

    async def _fetch_work_package_activities(
        self, client: httpx.AsyncClient, wp_id: int | str
    ) -> list[dict[str, Any]]:
        """Fetches comments and activities for a specific work package."""
        url = f"{self.base_url}/api/v3/work_packages/{wp_id}/activities"
        try:
            response = await client.get(url, auth=self.auth, headers=self.headers)
            if response.status_code != 200:
                return []

            data = response.json()
            elements = data.get("_embedded", {}).get("elements", [])
            comments = []

            for elem in elements:
                comment_obj = elem.get("comment", {})
                comment_text = (
                    comment_obj.get("raw", "").strip()
                    if isinstance(comment_obj, dict)
                    else ""
                )

                if comment_text:
                    author_title = (
                        elem.get("_links", {}).get("author", {}).get("title", "Unknown")
                    )
                    created_at = elem.get("createdAt", "")
                    comments.append({
                        "author": author_title,
                        "created_at": created_at,
                        "text": comment_text,
                    })

            return comments
        except Exception:
            return []

    def _parse_work_package_hal(self, elem: dict[str, Any]) -> dict[str, Any]:
        wp_id = elem.get("id")
        subject = elem.get("subject", "")
        description_obj = elem.get("description", {})
        description = (
            description_obj.get("raw", "")
            if isinstance(description_obj, dict)
            else str(description_obj)
        )

        links = elem.get("_links", {})
        wp_type = links.get("type", {}).get("title", "Task")
        status = links.get("status", {}).get("title", "New")
        priority = links.get("priority", {}).get("title", "Normal")
        assignee = links.get("assignee", {}).get("title", "Unassigned")
        author = links.get("author", {}).get("title", "System")

        created_at = elem.get("createdAt", "")
        updated_at = elem.get("updatedAt", "")

        return {
            "id": wp_id,
            "subject": subject,
            "type": wp_type,
            "status": status,
            "priority": priority,
            "assignee": assignee,
            "author": author,
            "created_at": created_at,
            "updated_at": updated_at,
            "description": description,
        }

    def _generate_mock_work_packages(self, project_identifier: str) -> list[dict[str, Any]]:
        """Generates realistic mock work packages for testing without a live OpenProject instance."""
        return [
            {
                "id": 101,
                "subject": "Implement User Permission RBAC for Contract Module",
                "type": "Feature",
                "status": "In Progress",
                "priority": "High",
                "assignee": "Nguyen Van A",
                "author": "Tran Thi B",
                "created_at": "2026-09-01T09:00:00Z",
                "updated_at": "2026-09-10T14:30:00Z",
                "description": (
                    "Integrate role-based access control (RBAC) into the OpenEX contract system. "
                    "Ensure user permissions map strictly to project tables `contracts`, `contract_terms`, "
                    "and `contract_attachments`."
                ),
                "comments": [
                    {
                        "author": "Nguyen Van A",
                        "created_at": "2026-09-02T10:15:00Z",
                        "text": "Completed database schema design for RBAC permissions.",
                    },
                    {
                        "author": "Tran Thi B",
                        "created_at": "2026-09-05T16:00:00Z",
                        "text": "Approved schema design. Proceeding with FastAPI policy middleware implementation.",
                    },
                ],
            },
            {
                "id": 102,
                "subject": "Fix PostgreSQL Index Lock Failure during High Concurrent Uploads",
                "type": "Bug",
                "status": "Resolved",
                "priority": "Immediate",
                "assignee": "Le Van C",
                "author": "Nguyen Van A",
                "created_at": "2026-09-03T11:20:00Z",
                "updated_at": "2026-09-11T17:00:00Z",
                "description": (
                    "Investigated deadlock during pgvector HNSW index builds on concurrent document uploads. "
                    "Resolved by isolating transaction sessions per background task worker."
                ),
                "comments": [
                    {
                        "author": "Le Van C",
                        "created_at": "2026-09-04T15:00:00Z",
                        "text": "Fixed by adding row-level locking on document version creation.",
                    }
                ],
            },
        ]

    async def fetch_system_roles(self) -> dict[str, str]:
        """Fetch all roles from /api/v3/roles to map role IDs/hrefs to authentic titles."""
        if self.api_key == "mock" or self.base_url.startswith("mock"):
            return {
                "1": "Project Admin",
                "2": "Member",
                "3": "Reader",
                "4": "Project Lead",
                "5": "Developer",
            }
        roles_map: dict[str, str] = {}
        async with httpx.AsyncClient(timeout=15.0, verify=False, follow_redirects=True) as client:
            try:
                url = f"{self.base_url}/api/v3/roles"
                response = await client.get(url, auth=self.auth, headers=self.headers)
                if response.status_code == 200:
                    data = response.json()
                    elements = data.get("_embedded", {}).get("elements", [])
                    for elem in elements:
                        r_id = str(elem.get("id"))
                        r_name = elem.get("name") or elem.get("title")
                        if r_id and r_name:
                            roles_map[r_id] = r_name
                            roles_map[f"/api/v3/roles/{r_id}"] = r_name
            except Exception as e:
                print(f"[OpenProjectClient] Warning: could not fetch system roles: {e}")
        return roles_map

    async def fetch_project_members(
        self, project_identifier: str
    ) -> list[dict[str, Any]]:
        """Fetches authentic project memberships and users from OpenProject API v3."""
        if self.api_key == "mock" or self.base_url.startswith("mock"):
            return self._generate_mock_project_members(project_identifier)

        system_roles = await self.fetch_system_roles()
        members: list[dict[str, Any]] = []

        async with httpx.AsyncClient(timeout=25.0, verify=False, follow_redirects=True) as client:
            try:
                url = f"{self.base_url}/api/v3/projects/{project_identifier}/memberships"
                response = await client.get(url, auth=self.auth, headers=self.headers)
                if response.status_code == 200:
                    data = response.json()
                    elements = data.get("_embedded", {}).get("elements", [])
                    for elem in elements:
                        links = elem.get("_links", {})
                        embedded = elem.get("_embedded", {})
                        principal = links.get("principal", {})
                        user_name = principal.get("title", "").strip()
                        if not user_name or user_name.lower() in ("system", "anonymous"):
                            continue

                        # Extract authentic roles from _embedded and _links
                        extracted_roles: list[str] = []
                        # 1) Check embedded roles
                        for r in embedded.get("roles", []):
                            name = r.get("name") or r.get("title")
                            if name:
                                extracted_roles.append(name)

                        # 2) Check linked roles
                        for r in links.get("roles", []):
                            title = r.get("title")
                            href = r.get("href", "")
                            if title:
                                extracted_roles.append(title)
                            elif href and href in system_roles:
                                extracted_roles.append(system_roles[href])
                            elif href:
                                r_id = href.split("/")[-1]
                                if r_id in system_roles:
                                    extracted_roles.append(system_roles[r_id])

                        # Pick the most prioritized role if multiple exist
                        role = "Member"
                        if extracted_roles:
                            priority_keywords = [
                                "project admin", "admin", "project lead", "lead",
                                "manager", "developer", "engineer", "qa", "member", "reader"
                            ]
                            def role_rank(r_title: str) -> int:
                                lower = r_title.lower()
                                for idx, kw in enumerate(priority_keywords):
                                    if kw in lower:
                                        return idx
                                return len(priority_keywords)

                            sorted_roles = sorted(set(extracted_roles), key=role_rank)
                            role = sorted_roles[0]

                        # Fetch real corporate email from user profile
                        email = None
                        user_href = principal.get("href")
                        if user_href:
                            try:
                                user_resp = await client.get(
                                    f"{self.base_url}{user_href}", auth=self.auth, headers=self.headers
                                )
                                if user_resp.status_code == 200:
                                    u_data = user_resp.json()
                                    email = u_data.get("email") or u_data.get("mail")
                                    # If email is hidden in profile, check if login username is an email or corporate handle
                                    if not email:
                                        login = u_data.get("login", "")
                                        if "@" in login:
                                            email = login
                                        elif login and len(login) > 2:
                                            email = f"{login.lower()}@tgl-sol.com"
                            except Exception:
                                pass

                        if not email or any(ord(c) > 127 for c in email):
                            email = sanitize_to_ascii_email(user_name, domain="tgl-sol.com")

                        members.append({
                            "name": user_name,
                            "email": email,
                            "role": role,
                            "department": "Engineering",
                        })

                return members
            except Exception as exc:
                print(f"[OpenProjectClient] Warning: Could not fetch project members from OpenProject: {exc}")
                return []

    def _generate_mock_project_members(self, project_identifier: str) -> list[dict[str, Any]]:
        """Generates realistic mock project members with authentic roles and corporate ASCII emails."""
        return [
            {
                "name": "Dương Hồng Quân",
                "email": "quan.duong@tgl-sol.com",
                "role": "Project Lead",
                "department": "Engineering",
            },
            {
                "name": "Nguyễn Văn A",
                "email": "a.nguyen@tgl-sol.com",
                "role": "Project Admin",
                "department": "DevOps & Cloud",
            },
            {
                "name": "Trần Thị B",
                "email": "b.tran@tgl-sol.com",
                "role": "Developer",
                "department": "Backend Core",
            },
            {
                "name": "Lê Văn C",
                "email": "c.le@tgl-sol.com",
                "role": "QA Engineer",
                "department": "Quality Assurance",
            },
        ]

