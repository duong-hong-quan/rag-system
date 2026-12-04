"""Full-corpus in-memory BM25 (Okapi) over the access-filtered chunks.

The Postgres full-text retriever (`ts_rank`, `simple` config) is not BM25 and so is a weak
or at least differently-behaving baseline. This retriever indexes every visible chunk (up to
`max_chunks`) and scores with `rank_bm25`.

The index is cached process-wide per access scope. Every search first reads the identity of
the chunks visible to the caller and rebuilds when it differs from the cached one, so
ingest, delete and re-tag are picked up no matter which process made them. This relies on
chunk text being immutable: re-indexing deletes chunks and inserts new ids. Building and
scoring run in a worker thread, off the event loop."""

import asyncio
import copy
import hashlib
import uuid
import weakref
from collections import OrderedDict
from collections.abc import Iterable
from dataclasses import dataclass, replace
from typing import Any

from rank_bm25 import BM25Okapi
from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.passage_factory import passage_from_hit
from ragapp.modules.retrieval.repository import ChunkHit, ChunkRepository
from ragapp.modules.retrieval.tokenizer import tokenize

# Each entry holds the chunk texts of one access scope, so keep the number of scopes bounded.
MAX_CACHED_SCOPES = 16

_Key = tuple[uuid.UUID | None, tuple[str, ...], bool, int]


@dataclass(frozen=True)
class _CachedChunk:
    """The `Chunk` fields passages are built from, detached from any database session."""

    id: uuid.UUID
    document_version_id: uuid.UUID
    chunk_index: int
    text: str
    access_tag: str
    chunk_metadata: dict[str, Any] | None


@dataclass(frozen=True)
class _Index:
    signature: str
    hits: list[ChunkHit]
    bm25: BM25Okapi


_cache: OrderedDict[_Key, _Index] = OrderedDict()
# asyncio locks belong to one event loop, hence one lock table per loop.
_locks: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, dict[_Key, asyncio.Lock]]" = (
    weakref.WeakKeyDictionary()
)


def clear_bm25_cache() -> None:
    _cache.clear()
    _locks.clear()


def _signature(rows: Iterable[tuple]) -> str:
    """Order-independent digest of `ChunkRepository.fetch_allowed_signature` rows."""
    digest = hashlib.sha256()
    for line in sorted(repr(tuple(str(v) for v in row)) for row in rows):
        digest.update(line.encode("utf-8"))
        digest.update(b"\n")
    return digest.hexdigest()


def _snapshot(hit: ChunkHit) -> ChunkHit:
    chunk = hit.chunk
    return replace(
        hit,
        chunk=_CachedChunk(
            id=chunk.id,
            document_version_id=chunk.document_version_id,
            chunk_index=chunk.chunk_index,
            text=chunk.text,
            access_tag=chunk.access_tag,
            chunk_metadata=chunk.chunk_metadata,
        ),
    )


def _build(hits: list[ChunkHit], segment_vi: bool) -> BM25Okapi:
    return BM25Okapi([tokenize(h.chunk.text, segment_vi) or ["_"] for h in hits])


def _rank(index: _Index, query: str, segment_vi: bool, top_k: int) -> list[ScoredPassage]:
    scores = index.bm25.get_scores(tokenize(query, segment_vi))
    order = sorted(range(len(index.hits)), key=lambda i: scores[i], reverse=True)[:top_k]
    passages = []
    for rank, i in enumerate(order, start=1):
        hit = index.hits[i]
        passage = passage_from_hit(hit, score=float(scores[i]), rank=rank, retriever="bm25_full")
        # Metadata is nested; callers must not be able to alter the cached copy.
        passages.append(replace(passage, metadata=copy.deepcopy(passage.metadata)))
    return passages


class FullCorpusBM25Retriever:
    def __init__(
        self, session: AsyncSession, segment_vi: bool = False, max_chunks: int = 50_000
    ) -> None:
        self._chunks = ChunkRepository(session)
        self._segment_vi = segment_vi
        self._max_chunks = max_chunks

    async def _get_index(self, access_filter: AccessFilter) -> _Index | None:
        tags = tuple(sorted(set(access_filter.allowed_tags)))
        key = (access_filter.project_id, tags, self._segment_vi, self._max_chunks)
        signature = _signature(await self._chunks.fetch_allowed_signature(access_filter))

        cached = _cache.get(key)
        if cached is not None and cached.signature == signature:
            _cache.move_to_end(key)
            return cached

        locks = _locks.setdefault(asyncio.get_running_loop(), {})
        async with locks.setdefault(key, asyncio.Lock()):
            # Another request may have built this index while we waited.
            cached = _cache.get(key)
            if cached is not None and cached.signature == signature:
                return cached

            hits = await self._chunks.fetch_allowed(access_filter, limit=self._max_chunks)
            if not hits:
                _cache.pop(key, None)
                return None
            hits = [_snapshot(h) for h in hits]
            bm25 = await asyncio.to_thread(_build, hits, self._segment_vi)
            # Describe what was actually indexed, in case the corpus changed since the check.
            # A truncated fetch cannot describe the whole scope, so keep the checked value.
            if len(hits) < self._max_chunks:
                signature = _signature(
                    (h.chunk.id, h.chunk.access_tag, h.document_title, h.file_name, h.source_format)
                    for h in hits
                )
            index = _Index(signature=signature, hits=hits, bm25=bm25)
            _cache[key] = index
            _cache.move_to_end(key)
            while len(_cache) > MAX_CACHED_SCOPES:
                _cache.popitem(last=False)
            return index

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        index = await self._get_index(access_filter)
        if index is None:
            return []
        return await asyncio.to_thread(_rank, index, query, self._segment_vi, top_k)
