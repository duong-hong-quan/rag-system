"""Canned retriever for wiring the end-to-end query pipeline before any real
retrieval exists (plan §3b step 2) — lets the frontend, API, and orchestration
be built and tested against deterministic fake evidence."""

from ragapp.retrieval.access_filter import AccessFilter
from ragapp.retrieval.base import ScoredPassage

_CANNED_PASSAGES = [
    ScoredPassage(
        passage_id="stub-1",
        document_id="stub-doc-1",
        text="The quarterly compliance policy requires all access requests to be logged.",
        score=0.92,
        access_tag="public",
        metadata={"document_title": "Compliance Policy v3"},
    ),
    ScoredPassage(
        passage_id="stub-2",
        document_id="stub-doc-2",
        text="Internal wiki: on-call rotation is handled via the scheduling tool.",
        score=0.81,
        access_tag="internal",
        metadata={"document_title": "On-call Handbook"},
    ),
]


class StubRetriever:
    """Implements the `Retriever` Protocol with hardcoded data, still honoring
    the access-filter contract so downstream guardrail/citation code is
    exercised realistically."""

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        allowed = [p for p in _CANNED_PASSAGES if access_filter.allows(p.access_tag)]
        return allowed[:top_k]
