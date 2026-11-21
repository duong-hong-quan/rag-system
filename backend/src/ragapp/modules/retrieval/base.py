"""Retriever contract. BM25, dense, and hybrid retrievers all implement this
Protocol so the query pipeline and the evaluation harness can swap backends
(including a BM25-only baseline for RQ1) without touching calling code."""

from dataclasses import dataclass, field
from typing import Protocol

from ragapp.modules.retrieval.access_filter import AccessFilter


@dataclass(frozen=True)
class ScoredPassage:
    """A retrieved unit of evidence, carried through fusion, re-ranking, and
    into the generator's citation mapping."""

    passage_id: str
    # The DocumentVersion whose text this passage came from, not the logical
    # Document — a citation must point at the exact version that was
    # embedded, since a later version's chunks/wording may differ.
    document_id: str
    text: str
    score: float
    access_tag: str
    metadata: dict = field(default_factory=dict)
    # Populated by individual retrievers before fusion so RRF can rank by
    # source list rather than needing calibrated cross-retriever scores.
    source_rank: int | None = None
    source_retriever: str | None = None


class Retriever(Protocol):
    """`access_filter` MUST be applied before scoring/ranking (permission-aware
    retrieval, not a post-filter) — see access_filter.py for why."""

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]: ...
