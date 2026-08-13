"""Permission-aware access filtering: the project's core contribution.

Filtering candidates by access tag BEFORE scoring (not discarding disallowed
results after ranking) avoids leaking the existence/relevance of restricted
documents through ranking side-channels (proposal §rationale, following
Jeong & Lee 2025). BM25 and dense retrievers must both build their queries
from the same `AccessFilter` so the invariant cannot drift between them.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class AccessFilter:
    """Shared filter spec consumed identically by every retriever backend."""

    allowed_tags: tuple[str, ...]

    @classmethod
    def from_tags(cls, tags: list[str]) -> "AccessFilter":
        return cls(allowed_tags=tuple(tags))

    def sql_predicate(self, column: str = "access_tag") -> tuple[str, dict]:
        """SQL WHERE-clause fragment + bind params, for both the BM25
        (tsvector) and dense (pgvector kNN) query builders — the single
        choke point that keeps "filter before scoring" true for both paths.
        """
        if not self.allowed_tags:
            return "1=0", {}
        placeholders = ", ".join(f":tag_{i}" for i in range(len(self.allowed_tags)))
        params = {f"tag_{i}": tag for i, tag in enumerate(self.allowed_tags)}
        return f"{column} IN ({placeholders})", params

    def allows(self, access_tag: str) -> bool:
        return access_tag in self.allowed_tags
