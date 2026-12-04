"""Repositories against a fake session: the tests inspect the SQL they would send."""

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from sqlalchemy.dialects import postgresql

import ragapp.persistence.models  # noqa: F401  (registers every ORM relationship)
from ragapp.modules.ingestion.models import Document, DocumentVersion
from ragapp.modules.ingestion.repository import DocumentRepository, DocumentVersionRepository
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.models import Chunk
from ragapp.modules.retrieval.repository import ChunkRepository

PROJECT_ID = uuid.uuid4()
SCOPED = AccessFilter.from_tags(["public", "internal"], project_id=PROJECT_ID)
UNSCOPED = AccessFilter.from_tags(["public"])
NOTHING = AccessFilter.from_tags([], project_id=PROJECT_ID)


def _session(*results):
    session = MagicMock()
    session.execute = AsyncMock(side_effect=list(results) if results else None)
    session.flush = AsyncMock()
    session.delete = AsyncMock()
    session.get = AsyncMock()
    return session


def _compiled(session, call=0):
    stmt = session.execute.await_args_list[call].args[0]
    compiled = stmt.compile(dialect=postgresql.dialect())
    return str(compiled), compiled.params


class Row(tuple):
    """Positional access like SQLAlchemy's Row, plus the labelled columns."""

    def __new__(cls, chunk, second=None, logical_id=None):
        row = super().__new__(cls, (chunk, second))
        row.document_title = "Title"
        row.file_name = "f.pdf"
        row.logical_document_id = logical_id
        row.source_format = "pdf"
        return row


def _rows(*rows):
    result = MagicMock()
    result.all.return_value = list(rows)
    return result


async def test_add_many_strips_null_bytes_from_text_and_nested_metadata():
    session = _session()
    chunk = Chunk(text="a\x00b", chunk_metadata={"k\x00": ["v\x00", {"n": "m\x00"}], "i": 3})
    empty = Chunk(text="", chunk_metadata={})

    await ChunkRepository(session).add_many([chunk, empty])

    assert chunk.text == "ab"
    assert chunk.chunk_metadata == {"k": ["v", {"n": "m"}], "i": 3}
    session.add_all.assert_called_once_with([chunk, empty])
    session.flush.assert_awaited_once()


@pytest.mark.parametrize("rowcount, expected", [(4, 4), (None, 0)])
async def test_delete_by_version_targets_only_that_version(rowcount, expected):
    session = _session(SimpleNamespace(rowcount=rowcount))
    version_id = uuid.uuid4()

    assert await ChunkRepository(session).delete_by_version(version_id) == expected

    sql, params = _compiled(session)
    assert sql.startswith("DELETE FROM chunks")
    assert "chunks.document_version_id =" in sql
    assert version_id in params.values()


@pytest.mark.parametrize(
    "method, args",
    [
        ("fetch_allowed", ()),
        ("fetch_allowed_signature", ()),
        ("search_by_text", ("query", )),
        ("search_by_vector", ([0.1], )),
    ],
)
async def test_empty_tag_set_never_reaches_the_database(method, args):
    session = _session()
    extra = (5,) if method.startswith("search") else ()

    assert await getattr(ChunkRepository(session), method)(*args, NOTHING, *extra) == []

    session.execute.assert_not_awaited()


@pytest.mark.parametrize("access, scoped", [(SCOPED, True), (UNSCOPED, False)])
async def test_fetch_allowed_filters_by_tag_and_project(access, scoped):
    chunk = Chunk(text="t")
    logical_id = uuid.uuid4()
    session = _session(_rows(Row(chunk, logical_id=logical_id), Row(chunk)))

    hits = await ChunkRepository(session).fetch_allowed(access, limit=7)

    assert [(h.chunk, h.score, h.logical_document_id) for h in hits] == [
        (chunk, 0.0, str(logical_id)),
        (chunk, 0.0, None),
    ]
    assert (hits[0].document_title, hits[0].file_name, hits[0].source_format) == (
        "Title",
        "f.pdf",
        "pdf",
    )
    sql, params = _compiled(session)
    assert "chunks.access_tag IN" in sql
    assert ("documents.project_id =" in sql) is scoped
    assert list(access.allowed_tags) in params.values()
    assert (PROJECT_ID in params.values()) is scoped
    assert 7 in params.values()


async def test_signature_returns_identity_columns_without_text():
    row = SimpleNamespace(
        id=1, access_tag="public", document_title="T", file_name="f", source_format="pdf"
    )
    session = _session(_rows(row))

    assert await ChunkRepository(session).fetch_allowed_signature(SCOPED) == [
        (1, "public", "T", "f", "pdf")
    ]
    sql, _ = _compiled(session)
    assert "chunks.text" not in sql and "chunks.embedding" not in sql
    assert "documents.project_id =" in sql


async def test_blank_text_query_is_ignored():
    session = _session()

    assert await ChunkRepository(session).search_by_text("   ", SCOPED, 5) == []

    session.execute.assert_not_awaited()


@pytest.mark.parametrize("access, scoped", [(SCOPED, True), (UNSCOPED, False)])
async def test_text_search_returns_strict_matches_first(access, scoped):
    chunk = Chunk(text="t")
    session = _session(_rows(Row(chunk, 0.8)))

    hits = await ChunkRepository(session).search_by_text("login screen", access, 3)

    assert [h.score for h in hits] == [0.8]
    assert session.execute.await_count == 1
    sql, params = _compiled(session)
    assert "websearch_to_tsquery" in sql
    assert "chunks.access_tag IN" in sql
    assert ("documents.project_id =" in sql) is scoped
    assert 3 in params.values()


@pytest.mark.parametrize("access, scoped", [(SCOPED, True), (UNSCOPED, False)])
async def test_text_search_relaxes_to_or_query_with_sanitised_terms(access, scoped):
    session = _session(_rows(), _rows(Row(Chunk(text="t"), 0.2)))

    hits = await ChunkRepository(session).search_by_text(
        "where is SCREEN-000 's login? 42 a", access, 3
    )

    assert [h.score for h in hits] == [0.2]
    sql, params = _compiled(session, 1)
    assert "to_tsquery" in sql and "websearch_to_tsquery" not in sql
    # Punctuation is stripped; one-letter and purely numeric terms are dropped.
    assert "'where' | 'is' | 'SCREEN-000' | 'login'" in params.values()
    assert "chunks.access_tag IN" in sql
    assert ("documents.project_id =" in sql) is scoped


async def test_text_search_without_usable_terms_or_matches_returns_empty():
    session = _session(_rows())
    assert await ChunkRepository(session).search_by_text("7 ?", SCOPED, 3) == []
    assert session.execute.await_count == 1

    session = _session(_rows(), _rows())
    assert await ChunkRepository(session).search_by_text("nothing here", SCOPED, 3) == []
    assert session.execute.await_count == 2


async def test_text_search_swallows_unsupported_dialect_errors():
    session = _session(RuntimeError("no tsvector"))

    assert await ChunkRepository(session).search_by_text("login", SCOPED, 3) == []


@pytest.mark.parametrize("access, scoped", [(SCOPED, True), (UNSCOPED, False)])
async def test_vector_search_filters_before_ranking(access, scoped):
    chunk = Chunk(text="t")
    session = _session(MagicMock(), _rows(Row(chunk, 0.25)))

    hits = await ChunkRepository(session).search_by_vector([0.1, 0.2], access, 9)

    assert [(h.chunk, h.score) for h in hits] == [(chunk, 0.25)]
    assert "hnsw.iterative_scan = strict_order" in str(session.execute.await_args_list[0].args[0])
    sql, params = _compiled(session, 1)
    assert "chunks.access_tag IN" in sql
    assert "chunks.embedding IS NOT NULL" in sql
    assert ("documents.project_id =" in sql) is scoped
    assert "ORDER BY" in sql and 9 in params.values()


# --- documents and versions -----------------------------------------------------


def _scalar(value):
    result = MagicMock()
    result.scalar_one_or_none.return_value = value
    return result


def _scalars(*values):
    result = MagicMock()
    result.scalars.return_value.all.return_value = list(values)
    return result


@pytest.mark.parametrize(
    "repository, model", [(DocumentRepository, Document), (DocumentVersionRepository, DocumentVersion)]
)
async def test_add_and_get(repository, model):
    session = _session()
    session.get.return_value = "found"
    entity, key = model(), uuid.uuid4()

    assert await repository(session).add(entity) is entity
    assert await repository(session).get(key) == "found"

    session.add.assert_called_once_with(entity)
    session.flush.assert_awaited_once()
    session.get.assert_awaited_once_with(model, key)


@pytest.mark.parametrize(
    "repository, column",
    [(DocumentRepository, "document_id"), (DocumentVersionRepository, "latest_version_id")],
)
async def test_delete_cleans_sync_records_before_the_row(repository, column):
    session = _session()
    entity, key = object(), uuid.uuid4()
    session.get.return_value = entity

    assert await repository(session).delete(key) is True

    stmt, params = session.execute.await_args.args
    assert f"DELETE FROM openproject_sync_records WHERE {column} =" in str(stmt)
    assert list(params.values()) == [key]
    session.delete.assert_awaited_once_with(entity)

    session = _session()
    session.get.return_value = None
    assert await repository(session).delete(key) is False
    session.execute.assert_not_awaited()
    session.delete.assert_not_awaited()


async def test_document_queries():
    key = uuid.uuid4()
    session = _session(_scalar("doc"), _scalars("a", "b"))
    repo = DocumentRepository(session)

    assert await repo.get_with_versions(key) == "doc"
    assert await repo.list_by_project(PROJECT_ID) == ["a", "b"]

    assert key in _compiled(session, 0)[1].values()
    sql, params = _compiled(session, 1)
    assert "documents.project_id =" in sql and "created_at DESC" in sql
    assert PROJECT_ID in params.values()


async def test_version_queries():
    key = uuid.uuid4()
    session = _session(_scalar("v"), _scalar(None), _scalar(6), _scalars("v2", "v1"))
    repo = DocumentVersionRepository(session)

    assert await repo.get_by_document_and_hash(key, "h" * 64) == "v"
    assert await repo.next_version_number(key) == 1
    assert await repo.next_version_number(key) == 7
    assert await repo.list_by_document(key) == ["v2", "v1"]

    assert {key, "h" * 64} <= set(_compiled(session, 0)[1].values())
    assert "max(document_versions.version_number)" in _compiled(session, 1)[0]
    assert "version_number DESC" in _compiled(session, 3)[0]
