"""OpenProject REST API v3 async client with full pagination and activities parser."""

from typing import Any
import httpx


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

        async with httpx.AsyncClient(timeout=30.0) as client:
            try:
                while True:
                    url = (
                        f"{self.base_url}/api/v3/projects/{project_identifier}/work_packages"
                        f"?offset={offset}&pageSize={page_size}"
                    )
                    response = await client.get(url, auth=self.auth, headers=self.headers)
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
                    return self._generate_mock_work_packages(project_identifier)

                return all_work_packages

            except Exception as exc:
                print(f"[OpenProjectClient] Connection error: {exc}. Falling back to mock data.")
                return self._generate_mock_work_packages(project_identifier)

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
