"""BM25 / dense / stub retrievers, access filter helpers and the tokenizer."""

import sys
import uuid
from types import ModuleType, SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from ragapp.modules.retrieval import tokenizer
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.bm25_retriever import BM25Retriever
from ragapp.modules.retrieval.dense_retriever import DenseRetriever
from ragapp.modules.retrieval.repository import ChunkHit
from ragapp.modules.retrieval.stub_retriever import StubRetriever

ACCESS = AccessFilter.from_tags(["public"])


def _hit(text, score=0.0, metadata=None):
    chunk = SimpleNamespace(
        id=uuid.uuid4(),
        document_version_id=uuid.uuid4(),
        text=text,
        access_tag="public",
        chunk_index=0,
        chunk_metadata=metadata or {},
    )
    return ChunkHit(chunk, score, "Title", "f.txt", "doc-1", "text")


async def test_bm25_uses_database_ranking_when_it_matches():
    retriever = BM25Retriever(MagicMock())
    hits = [_hit("a", 0.9), _hit("b", 0.4)]
    retriever._chunks = SimpleNamespace(
        search_by_text=AsyncMock(return_value=hits), fetch_allowed=AsyncMock()
    )

    passages = await retriever.search("a", ACCESS, top_k=2)

    assert [(p.text, p.score, p.source_rank, p.source_retriever) for p in passages] == [
        ("a", 0.9, 1, "bm25"),
        ("b", 0.4, 2, "bm25"),
    ]
    retriever._chunks.search_by_text.assert_awaited_once_with("a", ACCESS, 2)
    retriever._chunks.fetch_allowed.assert_not_awaited()


async def test_bm25_falls_back_to_in_memory_scoring_of_allowed_chunks():
    retriever = BM25Retriever(MagicMock())
    corpus = [_hit("site safety plan"), _hit("Concrete curing schedule"), _hit("budget report")]
    retriever._chunks = SimpleNamespace(
        search_by_text=AsyncMock(return_value=[]), fetch_allowed=AsyncMock(return_value=corpus)
    )

    passages = await retriever.search("CONCRETE curing", ACCESS, top_k=2)

    assert len(passages) == 2
    assert passages[0].text == "Concrete curing schedule"
    assert passages[0].score > passages[1].score
    assert [p.source_rank for p in passages] == [1, 2]
    retriever._chunks.fetch_allowed.assert_awaited_once_with(ACCESS, limit=500)


async def test_bm25_with_nothing_visible_returns_empty():
    retriever = BM25Retriever(MagicMock())
    retriever._chunks = SimpleNamespace(
        search_by_text=AsyncMock(return_value=[]), fetch_allowed=AsyncMock(return_value=[])
    )

    assert await retriever.search("anything", ACCESS, top_k=5) == []


async def test_dense_embeds_the_query_and_converts_distance_to_similarity():
    embedder = MagicMock()
    embedder.embed_query.return_value = [0.5, 0.5]
    retriever = DenseRetriever(MagicMock(), embedder)
    retriever._chunks = SimpleNamespace(
        search_by_vector=AsyncMock(return_value=[_hit("near", 0.1), _hit("far", 0.7)])
    )

    passages = await retriever.search("q", ACCESS, top_k=2)

    embedder.embed_query.assert_called_once_with("q")
    retriever._chunks.search_by_vector.assert_awaited_once_with([0.5, 0.5], ACCESS, 2)
    assert [p.score for p in passages] == pytest.approx([0.9, 0.3])
    assert [(p.source_rank, p.source_retriever) for p in passages] == [(1, "dense"), (2, "dense")]
    assert passages[0].metadata["document_title"] == "Title"


async def test_stub_retriever_respects_tags_and_top_k():
    stub = StubRetriever()

    only_public = await stub.search("q", AccessFilter.from_tags(["public"]), top_k=5)
    both = await stub.search("q", AccessFilter.from_tags(["public", "internal"]), top_k=1)

    assert [p.access_tag for p in only_public] == ["public"]
    assert len(both) == 1
    assert await stub.search("q", AccessFilter.from_tags([]), top_k=5) == []


@pytest.mark.parametrize(
    "project_id, expected",
    [
        (None, None),
        ("", None),
        ("not-a-uuid", None),
        ("12345678-1234-5678-1234-567812345678", uuid.UUID("12345678-1234-5678-1234-567812345678")),
        (uuid.UUID(int=5), uuid.UUID(int=5)),
        (42, None),
    ],
)
def test_access_filter_project_id_parsing(project_id, expected):
    assert AccessFilter.from_tags(["public"], project_id=project_id).project_id == expected


def test_access_filter_sql_predicate_binds_every_value():
    assert AccessFilter.from_tags([]).sql_predicate() == ("1=0", {})

    assert AccessFilter.from_tags(["a", "b"]).sql_predicate("c.tag") == (
        "c.tag IN (:tag_0, :tag_1)",
        {"tag_0": "a", "tag_1": "b"},
    )

    predicate, params = AccessFilter.from_tags(["a"], uuid.UUID(int=1)).sql_predicate()
    assert predicate == "access_tag IN (:tag_0) AND project_id = :project_id"
    assert params["project_id"] == str(uuid.UUID(int=1))


@pytest.fixture
def fresh_segmenter(monkeypatch):
    """Controls which optional Vietnamese segmentation libraries appear installed."""

    def install(**modules):
        for name in ("pyvi", "underthesea"):
            # None in sys.modules makes the import raise ImportError.
            monkeypatch.setitem(sys.modules, name, modules.get(name))
        tokenizer._segmenter.cache_clear()

    yield install
    tokenizer._segmenter.cache_clear()


def test_tokenize_normalises_unicode_and_case():
    decomposed = "Công VIỆC, 2026!"

    assert tokenizer.tokenize(decomposed) == ["công", "việc", "2026"]


def test_tokenize_uses_pyvi_and_drops_punctuation_tokens(fresh_segmenter):
    module = ModuleType("pyvi")
    module.ViTokenizer = SimpleNamespace(tokenize=lambda t: t.replace("công việc", "công_việc"))
    fresh_segmenter(pyvi=module)

    assert tokenizer.segmenter_available() is True
    assert tokenizer.tokenize("Công việc , mới", segment_vi=True) == ["công_việc", "mới"]
    assert tokenizer.tokenize("Công việc", segment_vi=False) == ["công", "việc"]
    # A segmenter that leaves no word tokens falls back to the plain split.
    assert tokenizer.tokenize(" , ! ", segment_vi=True) == []


def test_tokenize_falls_back_to_underthesea(fresh_segmenter):
    module = ModuleType("underthesea")
    module.word_tokenize = lambda t: ["công việc", "mới"]
    fresh_segmenter(underthesea=module)

    assert tokenizer.tokenize("công việc mới", segment_vi=True) == ["công_việc", "mới"]


def test_tokenize_without_any_segmenter(fresh_segmenter):
    fresh_segmenter()

    assert tokenizer.segmenter_available() is False
    assert tokenizer.tokenize("công việc", segment_vi=True) == ["công", "việc"]
