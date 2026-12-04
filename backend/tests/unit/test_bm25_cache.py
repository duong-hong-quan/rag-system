"""The full-corpus BM25 index is cached across requests without changing results or access."""

import asyncio
import dataclasses
import threading
import uuid
from types import SimpleNamespace

import pytest
from rank_bm25 import BM25Okapi

import ragapp.evaluation  # noqa: F401  (registers ORM mappers)
from ragapp.modules.retrieval import lexical_bm25
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.hybrid_retriever import HybridRetriever
from ragapp.modules.retrieval.lexical_bm25 import FullCorpusBM25Retriever, clear_bm25_cache
from ragapp.modules.retrieval.repository import ChunkHit, ChunkRepository
from ragapp.modules.retrieval.tokenizer import tokenize

PROJECT_A, PROJECT_B = uuid.uuid4(), uuid.uuid4()
TEXTS = [
    "Màn hình đăng nhập SCREEN-000",
    "Order page performance optimisation",
    "Đăng nhập thất bại hiển thị thông báo lỗi",
    "Security risk evidence for the order API",
    "Bảng trạng thái đơn hàng",
    "Transfer notes for the backend team",
]


def _hit(text: str, tag: str = "internal", title: str = "Spec") -> ChunkHit:
    chunk = SimpleNamespace(
        id=uuid.uuid4(),
        document_version_id=uuid.uuid4(),
        chunk_index=0,
        text=text,
        access_tag=tag,
        chunk_metadata={"section_path": ["intro"]},
    )
    return ChunkHit(
        chunk=chunk,
        score=0.0,
        document_title=title,
        file_name=f"{title}.docx",
        logical_document_id=str(uuid.uuid4()),
        source_format="docx",
    )


class _Corpus:
    """Stands in for `ChunkRepository`, applying the same tag and project scope."""

    def __init__(self) -> None:
        self.rows: list[tuple[uuid.UUID, ChunkHit]] = []
        self.fetches = 0

    def add(self, project: uuid.UUID, hit: ChunkHit) -> ChunkHit:
        self.rows.append((project, hit))
        return hit

    def visible(self, access: AccessFilter) -> list[ChunkHit]:
        return [
            hit
            for project, hit in self.rows
            if hit.chunk.access_tag in access.allowed_tags
            and access.project_id in (None, project)
        ]

    def __call__(self, session):
        return self

    async def fetch_allowed(self, access: AccessFilter, limit: int = 500) -> list[ChunkHit]:
        self.fetches += 1
        await asyncio.sleep(0)
        return self.visible(access)[:limit]

    async def fetch_allowed_signature(self, access: AccessFilter) -> list[tuple]:
        await asyncio.sleep(0)
        return [
            (h.chunk.id, h.chunk.access_tag, h.document_title, h.file_name, h.source_format)
            for h in reversed(self.visible(access))  # row order must not matter
        ]


@pytest.fixture
def corpus(monkeypatch):
    clear_bm25_cache()
    store = _Corpus()
    for text in TEXTS:
        store.add(PROJECT_A, _hit(text))
    monkeypatch.setattr(lexical_bm25, "ChunkRepository", store)
    yield store
    clear_bm25_cache()


ACCESS = AccessFilter.from_tags(["internal"], project_id=PROJECT_A)


async def _search(query: str, access: AccessFilter = ACCESS, top_k: int = 10):
    # A new retriever per call, as in production (one pipeline per request).
    return await FullCorpusBM25Retriever(None).search(query, access, top_k)


@pytest.mark.parametrize("query", ["đăng nhập", "order page", "không có từ nào khớp"])
async def test_same_ranking_and_scores_as_uncached_bm25(corpus, query):
    hits = corpus.visible(ACCESS)
    scores = BM25Okapi([tokenize(h.chunk.text) or ["_"] for h in hits]).get_scores(tokenize(query))
    order = sorted(range(len(hits)), key=lambda i: scores[i], reverse=True)
    expected = [(str(hits[i].chunk.id), float(scores[i])) for i in order]

    for _ in range(2):  # cold, then cached
        assert [(p.passage_id, p.score) for p in await _search(query)] == expected


async def test_index_is_built_once_across_requests(corpus):
    await _search("order")
    await _search("đăng nhập")
    assert corpus.fetches == 1


async def test_concurrent_first_requests_build_once(corpus):
    results = await asyncio.gather(*[_search("order") for _ in range(8)])
    assert corpus.fetches == 1
    assert all(r == results[0] for r in results)


async def test_build_runs_off_the_event_loop(corpus, monkeypatch):
    threads = []
    real = lexical_bm25._build

    def spy(*args):
        threads.append(threading.current_thread())
        return real(*args)

    monkeypatch.setattr(lexical_bm25, "_build", spy)
    await _search("order")
    assert threads and threads[0] is not threading.current_thread()


async def test_ingest_and_delete_are_visible_on_the_next_query(corpus):
    await _search("zebra")
    added = corpus.add(PROJECT_A, _hit("zebra crossing"))
    assert (await _search("zebra"))[0].passage_id == str(added.chunk.id)

    corpus.rows = [r for r in corpus.rows if r[1] is not added]
    assert str(added.chunk.id) not in {p.passage_id for p in await _search("zebra")}


async def test_retag_removes_the_chunk_from_the_old_scope(corpus):
    target = corpus.rows[0][1]
    assert str(target.chunk.id) in {p.passage_id for p in await _search("SCREEN")}
    target.chunk.access_tag = "confidential"
    assert str(target.chunk.id) not in {p.passage_id for p in await _search("SCREEN")}


async def test_renamed_document_refreshes_citation_metadata(corpus):
    await _search("order")
    project, hit = corpus.rows[1]
    corpus.rows[1] = (project, dataclasses.replace(hit, document_title="Renamed"))
    titles = {p.passage_id: p.metadata["document_title"] for p in await _search("order")}
    assert titles[str(hit.chunk.id)] == "Renamed"


async def test_emptied_scope_returns_nothing(corpus):
    await _search("order")
    corpus.rows.clear()
    assert await _search("order") == []


async def test_scopes_never_share_results(corpus):
    secret = corpus.add(PROJECT_A, _hit("order secret", tag="confidential"))
    other = corpus.add(PROJECT_B, _hit("order of project B"))
    cleared = AccessFilter.from_tags(["internal", "confidential"], project_id=PROJECT_A)

    assert str(secret.chunk.id) in {p.passage_id for p in await _search("order", cleared)}
    restricted = {p.passage_id for p in await _search("order")}
    assert str(secret.chunk.id) not in restricted
    assert str(other.chunk.id) not in restricted
    only_b = AccessFilter.from_tags(["internal"], project_id=PROJECT_B)
    assert [p.passage_id for p in await _search("order", only_b)] == [str(other.chunk.id)]
    assert await _search("order", AccessFilter.from_tags([], project_id=PROJECT_A)) == []


async def test_returned_metadata_cannot_alter_the_cache(corpus):
    (await _search("order"))[0].metadata["section_path"].append("mutated")
    assert (await _search("order"))[0].metadata["section_path"] == ["intro"]


async def test_cache_is_bounded(corpus, monkeypatch):
    monkeypatch.setattr(lexical_bm25, "MAX_CACHED_SCOPES", 2)
    for tags in (["internal"], ["internal", "a"], ["internal", "b"]):
        await _search("order", AccessFilter.from_tags(tags, project_id=PROJECT_A))
    assert len(lexical_bm25._cache) == 2


async def test_signature_query_is_scoped_exactly_like_the_fetch():
    statements = []

    class _Session:
        async def execute(self, stmt):
            statements.append(stmt)
            return SimpleNamespace(all=lambda: [])

    access = AccessFilter.from_tags(["internal"], project_id=PROJECT_A)
    repo = ChunkRepository(_Session())
    await repo.fetch_allowed(access)
    await repo.fetch_allowed_signature(access)

    fetch, signature = (s.compile() for s in statements)
    where = str(fetch).split("WHERE", 1)[1].split("LIMIT")[0].strip()
    assert "access_tag IN" in where and "project_id" in where
    assert str(signature).split("WHERE", 1)[1].strip() == where
    assert "embedding" not in str(signature) and "chunks.text" not in str(signature)


async def test_hybrid_does_not_run_both_retrievers_on_the_session_at_once():
    running, overlaps = [], []

    class _Retriever:
        async def search(self, query, access_filter, top_k):
            overlaps.append(bool(running))
            running.append(self)
            await asyncio.sleep(0)
            running.remove(self)
            return []

    await HybridRetriever(_Retriever(), _Retriever()).search("q", ACCESS, 5)
    assert overlaps == [False, False]
