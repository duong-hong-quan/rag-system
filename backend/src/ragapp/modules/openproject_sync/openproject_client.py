"""OpenProject REST API v3 async client with full pagination and activities parser."""

import asyncio
import json
import logging
import re
import ssl
import unicodedata
import urllib.parse
import uuid
from typing import Any

import httpx

from ragapp.core.config import get_settings

logger = logging.getLogger(__name__)


def tls_verify() -> ssl.SSLContext | bool:
    """TLS setting for calls to OpenProject: verified unless explicitly switched off."""
    settings = get_settings()
    if not settings.openproject_verify_tls:
        return False
    if settings.openproject_ca_bundle:
        return ssl.create_default_context(cafile=settings.openproject_ca_bundle)
    return True

KNOWN_DEPT_PATTERNS = [
    r"Cloud\s+Solutions\s+Department",
    r"Quality\s+Management\s+Department",
    r"Software\s+Development\s+Department",
    r"(?:TNF|BA|QC|QA|HR|IT|DevOps|Frontend|Backend|Mobile)\s+Unit",
    r"(?:Delivery|R&D|Software)\s+Center",
    r"(?:[A-Za-z0-9&/–-]+\s+)?Department",
    r"(?:[A-Za-z0-9&/–-]+\s+)?Unit",
    r"(?:[A-Za-z0-9&/–-]+\s+)?Center",
    r"(?:[A-Za-z0-9&/–-]+\s+)?Division",
    r"(?:[A-Za-z0-9&/–-]+\s+)?Team",
    r"(?:[A-Za-z0-9&/–-]+\s+)?Group",
]
_COMBINED_DEPT_REGEX = "|".join(f"(?:{p})" for p in KNOWN_DEPT_PATTERNS)
EXACT_DEPT_REGEX = re.compile(rf"^({_COMBINED_DEPT_REGEX})\s*$", re.IGNORECASE)
DEPT_REGEX = re.compile(rf"^(.*?)\s+({_COMBINED_DEPT_REGEX})\s*$", re.IGNORECASE)


def parse_member_name_and_department(
    raw_name: str, default_dept: str = "Engineering"
) -> tuple[str, str]:
    """Separates user personal name from corporate department/unit suffixes commonly appended in OpenProject

    (e.g. 'Đặng Cloud Solutions Department' -> ('Đặng', 'Cloud Solutions Department')).
    """
    raw_name = raw_name.strip()
    exact_match = EXACT_DEPT_REGEX.match(raw_name)
    if exact_match:
        return "", exact_match.group(1).strip()

    match = DEPT_REGEX.match(raw_name)
    if match and match.group(1).strip():
        clean_name = match.group(1).strip()
        department = match.group(2).strip()
        return clean_name, department
    return raw_name, default_dept


def sanitize_to_ascii_email(name: str, domain: str = "tgl-sol.com") -> str:
    """Converts a user full name (including Vietnamese diacritics and stripping any department/unit suffixes)
    into a clean, standard ASCII corporate email.
    """
    clean_name, _ = parse_member_name_and_department(name)
    normalized = unicodedata.normalize("NFD", clean_name)
    ascii_name = "".join(c for c in normalized if unicodedata.category(c) != "Mn")
    ascii_name = ascii_name.replace("đ", "d").replace("Đ", "D")
    cleaned = re.sub(r"[^a-zA-Z0-9\s\.]", "", ascii_name).strip().lower()
    parts = [p for p in cleaned.split() if p]
    if not parts:
        return f"member.{uuid.uuid4().hex[:6]}@{domain}"
    if len(parts) == 1:
        slug = parts[0]
    else:
        vn_family_names = {
            "nguyen", "tran", "le", "pham", "hoang", "huynh", "phan", "vu", "vo",
            "dang", "bui", "do", "ho", "ngo", "duong", "ly"
        }
        # If parts[-1] is a common Vietnamese family name (e.g. Western order "Hữu Đăng Nguyễn")
        if parts[-1] in vn_family_names and parts[0] not in vn_family_names:
            slug = f"{parts[-2] if len(parts) > 2 else parts[0]}.{parts[-1]}"
        else:
            slug = f"{parts[-1]}.{parts[0]}"
    return f"{slug}@{domain}"


class OpenProjectClient:
    def __init__(self, base_url: str, api_key: str, sync_service_url: str | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        # OpenProject API v3 uses Basic auth with username 'apikey' and the API token as password
        self.auth = ("apikey", api_key)
        self.headers = {"Accept": "application/hal+json"}
        if sync_service_url is not None:
            self.sync_service_url = sync_service_url.rstrip("/") if sync_service_url else None
        else:
            try:
                s_url = get_settings().openproject_sync_service_url
                self.sync_service_url = s_url.rstrip("/") if s_url else None
            except Exception:
                self.sync_service_url = None

    async def test_connection(
        self, project_identifier: str | None = None
    ) -> tuple[bool, str, int | None]:
        """Tests connectivity and authentication with the OpenProject instance."""
        if self.api_key == "mock" or self.base_url.startswith("mock"):
            return True, "Kết nối mô phỏng thành công (Mock Mode)", 200

        # If a dedicated remote sync worker service is configured on a permitted IP, delegate to it
        if self.sync_service_url:
            try:
                async with httpx.AsyncClient(timeout=15.0) as client:
                    resp = await client.post(
                        f"{self.sync_service_url}/api/v1/test-connection",
                        json={
                            "base_url": self.base_url,
                            "api_key": self.api_key,
                            "openproject_project_identifier": project_identifier,
                        },
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        return (
                            data.get("success", False),
                            f"[Remote Worker] {data.get('message', '')}",
                            data.get("status_code", 200),
                        )
                    return False, f"Remote Sync Service HTTP {resp.status_code}: {resp.text}", resp.status_code
            except Exception as exc:
                logger.warning("Remote sync service connection test failed, fallback to direct: %s", exc)

        target_url = (
            f"{self.base_url}/api/v3/projects/{project_identifier}"
            if project_identifier
            else f"{self.base_url}/api/v3"
        )

        try:
            async with httpx.AsyncClient(timeout=10.0, verify=tls_verify(), follow_redirects=True) as client:
                resp = await client.get(target_url, auth=self.auth, headers=self.headers)
                if resp.status_code == 200:
                    data = resp.json()
                    proj_name = data.get("name") if isinstance(data, dict) else None
                    msg = (
                        f"Kết nối OpenProject thành công! Dự án: {proj_name}"
                        if proj_name
                        else "Kết nối tới OpenProject API v3 thành công!"
                    )
                    return True, msg, 200
                elif resp.status_code in (401, 403):
                    return False, f"Xác thực thất bại (HTTP {resp.status_code}). Vui lòng kiểm tra lại API Key.", resp.status_code
                elif resp.status_code == 404:
                    return False, f"Không tìm thấy dự án '{project_identifier}' trên OpenProject (HTTP 404).", 404
                else:
                    return False, f"Máy chủ OpenProject phản hồi mã lỗi: {resp.status_code}", resp.status_code
        except httpx.ConnectTimeout:
            return False, "Hết thời gian chờ kết nối (Timeout). Vui lòng kiểm tra địa chỉ URL hoặc cấu hình WireGuard VPN.", None
        except httpx.ConnectError as err:
            return False, f"Không thể kết nối đến máy chủ OpenProject ({err}). Kiểm tra WireGuard VPN nếu là server nội bộ.", None
        except Exception as exc:
            return False, f"Lỗi kiểm tra kết nối: {str(exc)}", None

    async def fetch_work_packages(
        self, project_identifier: str
    ) -> list[dict[str, Any]]:
        """Fetches all work packages (tickets) for a given OpenProject project,

        handling pagination automatically to fetch 100% of work packages.
        """
        if self.api_key == "mock" or self.base_url.startswith("mock"):
            return self._generate_mock_work_packages(project_identifier)

        # If a dedicated remote sync worker service is configured on a permitted IP, delegate to it
        if self.sync_service_url:
            try:
                async with httpx.AsyncClient(timeout=180.0) as client:
                    resp = await client.post(
                        f"{self.sync_service_url}/api/v1/work-packages",
                        json={
                            "base_url": self.base_url,
                            "api_key": self.api_key,
                            "openproject_project_identifier": project_identifier,
                        },
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        wps = []
                        for item in data.get("work_packages", []):
                            if item.get("id") == 0:
                                continue
                            raw = item.get("raw") or {}
                            wp_dict = {
                                "id": item["id"],
                                "subject": item.get("subject", raw.get("subject", f"Ticket #{item['id']}")),
                                "type": raw.get("type", "Task"),
                                "status": raw.get("status", "Open"),
                                "priority": raw.get("priority", "Normal"),
                                "assignee": raw.get("assignee", "Unassigned"),
                                "author": raw.get("author", "OpenProject"),
                                "created_at": raw.get("created_at", ""),
                                "updated_at": item.get("updated_at") or raw.get("updated_at", ""),
                                "description": raw.get("description", ""),
                                "comments": raw.get("comments", []),
                                "markdown_content": item.get("markdown_content"),
                            }
                            wps.append(wp_dict)
                        logger.info("Successfully fetched %d work packages via remote sync service %s", len(wps), self.sync_service_url)
                        return wps
                    logger.warning("Remote sync service returned HTTP %d: %s, falling back to direct fetch", resp.status_code, resp.text)
            except Exception as exc:
                logger.warning("Failed to fetch work packages via remote sync service (%s): %s. Falling back to direct fetch.", self.sync_service_url, exc)

        all_work_packages: list[dict[str, Any]] = []
        page_size = 100
        offset = 1
        last_response: httpx.Response | None = None
        current_url: str | None = (
            f"{self.base_url}/api/v3/projects/{project_identifier}/work_packages"
            f"?offset={offset}&pageSize={page_size}"
        )

        async with httpx.AsyncClient(timeout=30.0, verify=tls_verify(), follow_redirects=True) as client:
            try:
                while current_url:
                    response = await client.get(current_url, auth=self.auth, headers=self.headers)
                    last_response = response
                    if response.status_code != 200:
                        break

                    data = response.json()
                    elements = data.get("_embedded", {}).get("elements", [])
                    if not elements:
                        break

                    # Concurrently fetch activities for work packages on this page with semaphore
                    # to keep pagination fast while preventing rate-limiting
                    semaphore = asyncio.Semaphore(10)

                    async def _enrich_wp(elem: dict[str, Any], sem: asyncio.Semaphore = semaphore) -> dict[str, Any]:
                        parsed = self._parse_work_package_hal(elem)
                        wp_id = parsed.get("id")
                        if wp_id:
                            parsed["comments"] = await self._fetch_work_package_activities(
                                client, wp_id, semaphore=sem
                            )
                        else:
                            parsed["comments"] = []
                        return parsed

                    enriched_wps = await asyncio.gather(*[_enrich_wp(elem) for elem in elements])
                    all_work_packages.extend(enriched_wps)

                    total = data.get("total", 0)
                    if total and len(all_work_packages) >= total:
                        break

                    # OpenProject API v3 uses 'nextByOffset' or 'nextByCursor' in _links for pagination
                    links = data.get("_links", {})
                    next_link = (
                        links.get("nextByOffset")
                        or links.get("nextByCursor")
                        or links.get("next")
                    )

                    next_href = next_link.get("href") if isinstance(next_link, dict) else None
                    if next_href:
                        if next_href.startswith("http://") or next_href.startswith("https://"):
                            current_url = next_href
                        else:
                            current_url = f"{self.base_url}{next_href}"
                        offset += 1
                    elif total and len(all_work_packages) < total:
                        offset += 1
                        current_url = (
                            f"{self.base_url}/api/v3/projects/{project_identifier}/work_packages"
                            f"?offset={offset}&pageSize={page_size}"
                        )
                    elif len(elements) == page_size:
                        offset += 1
                        current_url = (
                            f"{self.base_url}/api/v3/projects/{project_identifier}/work_packages"
                            f"?offset={offset}&pageSize={page_size}"
                        )
                    else:
                        break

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

    async def fetch_single_work_package(
        self, work_package_id: int
    ) -> dict[str, Any] | None:
        """Fetches a single work package by its ID along with its comments."""
        if self.api_key == "mock" or self.base_url.startswith("mock"):
            mock_wps = self._generate_mock_work_packages("default")
            for wp in mock_wps:
                if wp.get("id") == work_package_id:
                    return wp
            return {
                "id": work_package_id,
                "subject": f"Ticket #{work_package_id}",
                "type": "Task",
                "status": "In Progress",
                "priority": "Normal",
                "assignee": "Lewis",
                "author": "OpenProject",
                "created_at": "",
                "updated_at": "",
                "description": f"Content for OpenProject Work Package #{work_package_id}",
                "comments": [],
            }

        url = f"{self.base_url}/api/v3/work_packages/{work_package_id}"
        async with httpx.AsyncClient(timeout=25.0, verify=tls_verify(), follow_redirects=True) as client:
            try:
                response = await client.get(url, auth=self.auth, headers=self.headers)
                if response.status_code != 200:
                    logger.warning(
                        "OpenProject returned status %s for work package %s",
                        response.status_code,
                        work_package_id,
                    )
                    return None
                elem = response.json()
                parsed = self._parse_work_package_hal(elem)
                parsed["comments"] = await self._fetch_work_package_activities(client, work_package_id)
                return parsed
            except Exception as exc:
                logger.warning("Failed to fetch work package %s: %s", work_package_id, exc)
                return None

    async def _fetch_work_package_activities(
        self,
        client: httpx.AsyncClient,
        wp_id: int | str,
        semaphore: asyncio.Semaphore | None = None,
    ) -> list[dict[str, Any]]:
        """Fetches comments and activities for a specific work package."""
        url = f"{self.base_url}/api/v3/work_packages/{wp_id}/activities"
        try:
            if semaphore:
                async with semaphore:
                    response = await client.get(url, auth=self.auth, headers=self.headers)
            else:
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
        async with httpx.AsyncClient(timeout=15.0, verify=tls_verify(), follow_redirects=True) as client:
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

        # If a dedicated remote sync worker service is configured on a permitted IP, delegate to it
        if self.sync_service_url:
            try:
                async with httpx.AsyncClient(timeout=60.0) as client:
                    resp = await client.post(
                        f"{self.sync_service_url}/api/v1/members",
                        json={
                            "base_url": self.base_url,
                            "api_key": self.api_key,
                            "openproject_project_identifier": project_identifier,
                        },
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        remote_members = []
                        for m in data.get("members", []):
                            remote_members.append({
                                "name": m["name"],
                                "email": m["email"],
                                "role": m.get("role", "Member"),
                                "department": m.get("department", "Engineering"),
                                "is_authentic_email": True,
                            })
                        logger.info(
                            "Successfully fetched %d members via remote sync service %s",
                            len(remote_members),
                            self.sync_service_url,
                        )
                        return remote_members
                    logger.warning("Remote sync service returned HTTP %d: %s, falling back to direct fetch", resp.status_code, resp.text)
            except Exception as exc:
                logger.warning("Failed to fetch members via remote sync service (%s): %s. Falling back to direct fetch.", self.sync_service_url, exc)

        system_roles = await self.fetch_system_roles()
        members: list[dict[str, Any]] = []

        async with httpx.AsyncClient(timeout=25.0, verify=tls_verify(), follow_redirects=True) as client:
            try:
                page_size = 100

                # 1. Resolve project numeric ID and memberships link from OpenProject
                proj_url = f"{self.base_url}/api/v3/projects/{project_identifier}"
                proj_resp = await client.get(proj_url, auth=self.auth, headers=self.headers)

                memberships_href: str | None = None
                numeric_proj_id: Any | None = None
                if proj_resp.status_code == 200:
                    proj_data = proj_resp.json()
                    numeric_proj_id = proj_data.get("id")
                    memberships_link = proj_data.get("_links", {}).get("memberships", {})
                    if isinstance(memberships_link, dict):
                        memberships_href = memberships_link.get("href")

                # 2. Determine initial memberships endpoint URL
                if memberships_href:
                    if memberships_href.startswith("http://") or memberships_href.startswith("https://"):
                        current_url: str = memberships_href
                    else:
                        current_url = f"{self.base_url}{memberships_href}"
                    sep = "&" if "?" in current_url else "?"
                    if "pageSize=" not in current_url:
                        current_url = f"{current_url}{sep}pageSize={page_size}"
                else:
                    # Fallback to direct /api/v3/memberships with project filter
                    filter_val = str(numeric_proj_id or project_identifier)
                    filter_json = json.dumps([{"project": {"operator": "=", "values": [filter_val]}}])
                    encoded_filter = urllib.parse.quote(filter_json)
                    current_url = (
                        f"{self.base_url}/api/v3/memberships?filters={encoded_filter}&pageSize={page_size}"
                    )

                # Pre-fetch global users catalog if available to batch-lookup emails and logins
                users_catalog: dict[str, dict[str, Any]] = {}
                try:
                    users_url = f"{self.base_url}/api/v3/users?pageSize=500"
                    u_resp = await client.get(users_url, auth=self.auth, headers=self.headers)
                    if u_resp.status_code == 200:
                        u_elements = u_resp.json().get("_embedded", {}).get("elements", [])
                        for u in u_elements:
                            u_id = str(u.get("id") or "")
                            u_login = (u.get("login") or "").strip()
                            u_name = (u.get("name") or "").strip()
                            u_self = u.get("_links", {}).get("self", {}).get("href", "")
                            if u_id:
                                users_catalog[u_id] = u
                            if u_self:
                                users_catalog[u_self] = u
                                users_catalog[u_self.split("/")[-1]] = u
                            if u_login:
                                users_catalog[u_login.lower()] = u
                            if u_name:
                                users_catalog[u_name.lower()] = u
                                c_n, _ = parse_member_name_and_department(u_name)
                                users_catalog[c_n.lower()] = u
                except Exception as e:
                    print(f"[OpenProjectClient] Global users catalog notice: {e}")

                while current_url:
                    response = await client.get(current_url, auth=self.auth, headers=self.headers)
                    if response.status_code != 200:
                        print(f"[OpenProjectClient] Warning: memberships request failed with HTTP {response.status_code}")
                        break
                    data = response.json()
                    elements = data.get("_embedded", {}).get("elements", [])
                    if not elements:
                        break
                    for elem in elements:
                        links = elem.get("_links", {})
                        embedded = elem.get("_embedded", {})
                        principal = links.get("principal", {})
                        user_name = principal.get("title", "").strip()
                        if not user_name:
                            user_name = embedded.get("principal", {}).get("name", "").strip()
                        if not user_name or user_name.lower() in ("system", "anonymous"):
                            continue

                        # Extract authentic roles from _embedded and _links
                        extracted_roles: list[str] = []

                        # 1) Check embedded roles (safely handle list or single dict)
                        raw_emb_roles = embedded.get("roles", [])
                        if isinstance(raw_emb_roles, dict):
                            raw_emb_roles = [raw_emb_roles]
                        elif not isinstance(raw_emb_roles, list):
                            raw_emb_roles = []

                        for r in raw_emb_roles:
                            if isinstance(r, dict):
                                name = r.get("name") or r.get("title")
                                if name:
                                    extracted_roles.append(name)

                        # 2) Check linked roles (safely handle list or single dict)
                        raw_link_roles = links.get("roles", []) or links.get("role", [])
                        if isinstance(raw_link_roles, dict):
                            raw_link_roles = [raw_link_roles]
                        elif not isinstance(raw_link_roles, list):
                            raw_link_roles = []

                        for r in raw_link_roles:
                            if isinstance(r, dict):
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
                            def role_rank(r_title: str, keywords: list[str] = priority_keywords) -> int:
                                lower = r_title.lower()
                                for idx, kw in enumerate(keywords):
                                    if kw in lower:
                                        return idx
                                return len(keywords)

                            sorted_roles = sorted(set(extracted_roles), key=role_rank)
                            role = sorted_roles[0]

                        clean_name, dept = parse_member_name_and_department(user_name)

                        # Locate user data from embedded principal, users_catalog, or API lookup
                        u_data: dict[str, Any] = {}
                        if isinstance(embedded.get("principal"), dict):
                            u_data = embedded.get("principal", {})

                        user_href = principal.get("href") or ""
                        u_id = user_href.split("/")[-1] if user_href else ""

                        if not u_data:
                            if user_href and user_href in users_catalog:
                                u_data = users_catalog[user_href]
                            elif u_id and u_id in users_catalog:
                                u_data = users_catalog[u_id]
                            elif user_name.lower() in users_catalog:
                                u_data = users_catalog[user_name.lower()]
                            elif clean_name.lower() in users_catalog:
                                u_data = users_catalog[clean_name.lower()]

                        if not u_data and user_href:
                            try:
                                if user_href.startswith("http://") or user_href.startswith("https://"):
                                    user_url = user_href
                                else:
                                    user_url = f"{self.base_url}{user_href}"
                                user_resp = await client.get(
                                    user_url, auth=self.auth, headers=self.headers
                                )
                                if user_resp.status_code == 200:
                                    u_data = user_resp.json()
                            except Exception as user_fetch_err:
                                print(f"[OpenProjectClient] Could not fetch user {user_href}: {user_fetch_err}")

                        # Extract name and department refinements from u_data if available
                        first_name = (u_data.get("firstName") or "").strip()
                        last_name = (u_data.get("lastName") or "").strip()
                        if first_name and last_name:
                            c_ln, d_ln = parse_member_name_and_department(last_name)
                            c_fn, d_fn = parse_member_name_and_department(first_name)
                            if d_ln != "Engineering":
                                clean_name = f"{first_name} {c_ln}".strip() if c_ln else first_name
                                dept = d_ln
                            elif d_fn != "Engineering":
                                clean_name = f"{c_fn} {last_name}".strip() if c_fn else last_name
                                dept = d_fn

                        # Extract authentic email from OpenProject user data
                        email: str | None = None
                        is_authentic = False

                        # 1. Direct email or mail field
                        raw_email = (u_data.get("email") or u_data.get("mail") or "").strip()
                        if raw_email and "@" in raw_email and not any(ord(c) > 127 for c in raw_email):
                            email = raw_email.lower()
                            is_authentic = True

                        # 2. _links.email or _links.mailto
                        if not email:
                            u_links = u_data.get("_links", {})
                            email_link = u_links.get("email", {}) or u_links.get("mailto", {})
                            if isinstance(email_link, dict):
                                e_href = email_link.get("href", "")
                                if e_href.startswith("mailto:"):
                                    e_href = e_href[7:]
                                if e_href and "@" in e_href and not any(ord(c) > 127 for c in e_href):
                                    email = e_href.strip().lower()
                                    is_authentic = True

                        # 3. Check login username handle
                        if not email:
                            login = (u_data.get("login") or "").strip()
                            if login and login.lower() not in ("system", "anonymous", "admin"):
                                if "@" in login and not any(ord(c) > 127 for c in login):
                                    email = login.lower()
                                    is_authentic = True
                                elif len(login) >= 2 and not any(ord(c) > 127 for c in login):
                                    email = f"{login.lower()}@tgl-sol.com"
                                    is_authentic = True

                        # 4. Fallback to ASCII sanitize if real email was not provided by OpenProject
                        if (
                            not email
                            or any(ord(c) > 127 for c in email)
                            or email.startswith(("department.", "unit.", "center.", "dept."))
                            or email.endswith("@openproject.internal")
                        ):
                            email = sanitize_to_ascii_email(clean_name, domain="tgl-sol.com")
                            is_authentic = False

                        members.append({
                            "name": clean_name,
                            "email": email,
                            "role": role,
                            "department": dept,
                            "is_authentic_email": is_authentic,
                        })

                    # Check next page link for memberships
                    links = data.get("_links", {})
                    next_link = (
                        links.get("nextByOffset")
                        or links.get("nextByCursor")
                        or links.get("next")
                    )
                    next_href = next_link.get("href") if isinstance(next_link, dict) else None
                    if next_href:
                        if next_href.startswith("http://") or next_href.startswith("https://"):
                            current_url = next_href
                        else:
                            current_url = f"{self.base_url}{next_href}"
                    else:
                        break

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
                "is_authentic_email": True,
            },
            {
                "name": "Nguyễn Văn A",
                "email": "a.nguyen@tgl-sol.com",
                "role": "Project Admin",
                "department": "DevOps & Cloud",
                "is_authentic_email": True,
            },
            {
                "name": "Trần Thị B",
                "email": "b.tran@tgl-sol.com",
                "role": "Developer",
                "department": "Backend Core",
                "is_authentic_email": True,
            },
            {
                "name": "Lê Văn C",
                "email": "c.le@tgl-sol.com",
                "role": "QA Engineer",
                "department": "Quality Assurance",
                "is_authentic_email": True,
            },
        ]

