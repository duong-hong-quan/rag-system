"""Permission-aware access filtering: the project's core contribution.

Filtering candidates by access tag BEFORE scoring (not discarding disallowed
results after ranking) avoids leaking the existence/relevance of restricted
documents through ranking side-channels (proposal §rationale, following
Jeong & Lee 2025). BM25 and dense retrievers must both build their queries
from the same `AccessFilter` so the invariant cannot drift between them.
"""

import uuid
from dataclasses import dataclass


@dataclass(frozen=True)
class AccessFilter:
    """Shared filter spec consumed identically by every retriever backend."""

    allowed_tags: tuple[str, ...]
    project_id: uuid.UUID | None = None

    @classmethod
    def from_tags(
        cls, tags: list[str], project_id: uuid.UUID | str | None = None
    ) -> "AccessFilter":
        p_uuid = None
        if project_id:
            if isinstance(project_id, str):
                try:
                    p_uuid = uuid.UUID(project_id)
                except ValueError:
                    p_uuid = None
            elif isinstance(project_id, uuid.UUID):
                p_uuid = project_id
        return cls(allowed_tags=tuple(tags), project_id=p_uuid)

    def sql_predicate(self, column: str = "access_tag") -> tuple[str, dict]:
        """SQL WHERE-clause fragment + bind params."""
        if not self.allowed_tags:
            return "1=0", {}
        placeholders = ", ".join(f":tag_{i}" for i in range(len(self.allowed_tags)))
        params = {f"tag_{i}": tag for i, tag in enumerate(self.allowed_tags)}
        pred = f"{column} IN ({placeholders})"
        if self.project_id:
            pred += " AND project_id = :project_id"
            params["project_id"] = str(self.project_id)
        return pred, params

    def allows(self, access_tag: str) -> bool:
        return access_tag in self.allowed_tags

