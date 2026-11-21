"""Multi-layer in-memory caching for the RAG query pipeline.

Provides:
1. `QueryEmbeddingCache`: Thread-safe LRU + TTL cache for normalized query embeddings
   so repeated or popular queries bypass CPU/GPU Sentence-BERT inference.
2. `TenantScopedQueryCache`: Thread-safe LRU + TTL cache for grounded RAG pipeline
   results, strictly isolated by `(project_id, project_corpus_epoch, allowed_tags,
   normalized_query, conversation_history)` to guarantee zero cross-tenant or
   cross-RBAC leakage and instant invalidation on document mutations.
"""

from __future__ import annotations

import hashlib
import json
import threading
import time
import unicodedata
import uuid
from collections import OrderedDict
from dataclasses import dataclass

from ragapp.modules.citations import Citation
from ragapp.modules.query_pipeline.intent_classifier import QueryIntent
from ragapp.modules.retrieval.access_filter import AccessFilter

GLOBAL_PROJECT_SCOPE = "__global__"


def normalize_cache_text(text: str) -> str:
    """Normalizes Unicode NFC, trims, collapses whitespace, and casefolds query text."""
    normalized = unicodedata.normalize("NFC", text or "").strip()
    collapsed = " ".join(normalized.split())
    return collapsed.casefold()


@dataclass(frozen=True)
class _EmbeddingEntry:
    vector: tuple[float, ...]
    expires_at: float


class QueryEmbeddingCache:
    """Thread-safe bounded LRU + TTL cache for query embedding vectors."""

    def __init__(self, max_entries: int = 1024, ttl_seconds: float = 3600.0) -> None:
        self._max_entries = max(1, max_entries)
        self._ttl_seconds = max(1.0, ttl_seconds)
        self._lock = threading.RLock()
        self._store: OrderedDict[str, _EmbeddingEntry] = OrderedDict()
        self.hits = 0
        self.misses = 0

    def _make_key(self, model_name: str, query: str) -> str:
        norm = normalize_cache_text(query)
        raw = f"{model_name}|{norm}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def get(self, model_name: str, query: str) -> list[float] | None:
        key = self._make_key(model_name, query)
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                self.misses += 1
                return None
            if now >= entry.expires_at:
                self._store.pop(key, None)
                self.misses += 1
                return None
            self._store.move_to_end(key)
            self.hits += 1
            return list(entry.vector)

    def set(self, model_name: str, query: str, vector: list[float]) -> None:
        if not vector:
            return
        key = self._make_key(model_name, query)
        expires_at = time.monotonic() + self._ttl_seconds
        with self._lock:
            self._store[key] = _EmbeddingEntry(vector=tuple(vector), expires_at=expires_at)
            self._store.move_to_end(key)
            while len(self._store) > self._max_entries:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()
            self.hits = 0
            self.misses = 0


@dataclass(frozen=True)
class CachedQueryEntry:
    answer: str
    citations: tuple[Citation, ...]
    abstained: bool
    confidence: float
    intent: QueryIntent
    expires_at: float


class TenantScopedQueryCache:
    """Thread-safe LRU + TTL cache for RAG responses with O(1) project epoch invalidation."""

    def __init__(self, max_entries: int = 512, ttl_seconds: float = 600.0) -> None:
        self._max_entries = max(1, max_entries)
        self._ttl_seconds = max(1.0, ttl_seconds)
        self._lock = threading.RLock()
        self._store: OrderedDict[str, CachedQueryEntry] = OrderedDict()
        self._epochs: dict[str, int] = {}
        self.hits = 0
        self.misses = 0

    def get_project_epoch(self, project_id: uuid.UUID | str | None) -> int:
        scope = str(project_id) if project_id else GLOBAL_PROJECT_SCOPE
        with self._lock:
            return self._epochs.get(scope, 0)

    def bump_project_epoch(self, project_id: uuid.UUID | str | None = None) -> int:
        """Invalidates cached queries for `project_id` (and global unscoped queries)."""
        with self._lock:
            global_epoch = self._epochs.get(GLOBAL_PROJECT_SCOPE, 0) + 1
            self._epochs[GLOBAL_PROJECT_SCOPE] = global_epoch
            if project_id:
                scope = str(project_id)
                next_epoch = self._epochs.get(scope, 0) + 1
                self._epochs[scope] = next_epoch
                return next_epoch
            return global_epoch

    def build_key(
        self,
        query: str,
        access_filter: AccessFilter,
        conversation_history: list[dict[str, str]] | None = None,
    ) -> str:
        scope = str(access_filter.project_id) if access_filter.project_id else GLOBAL_PROJECT_SCOPE
        epoch = self.get_project_epoch(scope)
        sorted_tags = sorted(set(access_filter.allowed_tags))
        norm_query = normalize_cache_text(query)
        recent_turns = [
            {
                "r": str(turn.get("role", "")),
                "c": normalize_cache_text(str(turn.get("content", ""))),
            }
            for turn in (conversation_history or [])[-6:]
            if turn.get("content")
        ]
        payload = json.dumps(
            {
                "p": scope,
                "e": epoch,
                "t": sorted_tags,
                "q": norm_query,
                "h": recent_turns,
            },
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        )
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()

    def peek(
        self,
        query: str,
        access_filter: AccessFilter,
        conversation_history: list[dict[str, str]] | None = None,
    ) -> bool:
        """Non-mutating check used by HTTP/SSE routers to set `X-RAG-Cache` header."""
        if not access_filter.allowed_tags:
            return False
        key = self.build_key(query, access_filter, conversation_history)
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None or now >= entry.expires_at:
                return False
            return True

    def get(
        self,
        query: str,
        access_filter: AccessFilter,
        conversation_history: list[dict[str, str]] | None = None,
    ) -> CachedQueryEntry | None:
        if not access_filter.allowed_tags:
            self.misses += 1
            return None
        key = self.build_key(query, access_filter, conversation_history)
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                self.misses += 1
                return None
            if now >= entry.expires_at:
                self._store.pop(key, None)
                self.misses += 1
                return None
            self._store.move_to_end(key)
            self.hits += 1
            return entry

    def set(
        self,
        query: str,
        access_filter: AccessFilter,
        conversation_history: list[dict[str, str]] | None,
        *,
        answer: str,
        citations: list[Citation],
        abstained: bool,
        confidence: float,
        intent: QueryIntent,
    ) -> None:
        if not access_filter.allowed_tags or not answer.strip():
            return
        key = self.build_key(query, access_filter, conversation_history)
        entry = CachedQueryEntry(
            answer=answer,
            citations=tuple(citations),
            abstained=abstained,
            confidence=confidence,
            intent=intent,
            expires_at=time.monotonic() + self._ttl_seconds,
        )
        with self._lock:
            self._store[key] = entry
            self._store.move_to_end(key)
            while len(self._store) > self._max_entries:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()
            self._epochs.clear()
            self.hits = 0
            self.misses = 0


query_embedding_cache = QueryEmbeddingCache()
query_result_cache = TenantScopedQueryCache()



class NullQueryCache(TenantScopedQueryCache):
    """Cache that never stores or returns anything. Evaluation runs must use it
    so repeated/ablated queries are always computed, never served from cache."""

    def peek(self, *args, **kwargs) -> bool:
        return False

    def get(self, *args, **kwargs):
        return None

    def set(self, *args, **kwargs) -> None:
        return None


def invalidate_project_query_cache(project_id: uuid.UUID | str | None = None) -> int:
    """Bumps the corpus epoch for a project so stale RAG cache entries are bypassed."""
    return query_result_cache.bump_project_epoch(project_id)


def reset_all_query_caches() -> None:
    """Clears all in-memory query and embedding caches (primarily for test isolation)."""
    query_embedding_cache.clear()
    query_result_cache.clear()
