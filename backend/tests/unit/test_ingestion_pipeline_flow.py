"""IngestionPipeline orchestration with faked repositories, storage and embedder."""

import hashlib
import io
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

import ragapp.persistence.models  # noqa: F401  (registers every ORM relationship)
from ragapp.modules.ingestion import pipeline as pipeline_mod
from ragapp.modules.ingestion.chunking.base import TextChunk
from ragapp.modules.ingestion.jobs import JobStage
from ragapp.modules.ingestion.parsers.base import ParsedDocument

PROJECT_ID = uuid.UUID("11111111-1111-1111-1111-111111111111")


class FakeStorage:
    def __init__(self, objects: dict[str, bytes] | None = None) -> None:
        self.objects = dict(objects or {})
        self.uploads: list[tuple[str, bytes, str]] = []

    def upload(self, key, data, content_type):
        self.uploads.append((key, data, content_type))
        self.objects[key] = data

    def get_object(self, key):
        return io.BytesIO(self.objects[key]), "application/octet-stream"


class FakeEmbedder:
    def __init__(self) -> None:
        self.batches: list[list[str]] = []

    def embed_documents(self, texts):
        self.batches.append(list(texts))
        return [[float(len(t))] for t in texts]


class LineChunker:
    def chunk(self, text):
        return [TextChunk(index=i, text=line) for i, line in enumerate(text.splitlines()) if line]


@pytest.fixture
def env(monkeypatch):
    storage = FakeStorage()
    invalidate = MagicMock()
    notify = AsyncMock()
    monkeypatch.setattr(pipeline_mod, "get_storage", lambda: storage)
    monkeypatch.setattr(pipeline_mod, "invalidate_project_query_cache", invalidate)
    monkeypatch.setattr("ragapp.modules.notifications.repository.send_notification", notify)

    session = MagicMock()
    session.commit = AsyncMock()
    session.execute = AsyncMock()
    embedder = FakeEmbedder()
    pipeline = pipeline_mod.IngestionPipeline(session, LineChunker(), embedder)

    async def add_document(document):
        document.id = uuid.uuid4()
        return document

    async def add_version(version):
        version.id = uuid.uuid4()
        return version

    pipeline._documents = SimpleNamespace(
        add=AsyncMock(side_effect=add_document),
        get=AsyncMock(return_value=None),
        get_with_versions=AsyncMock(return_value=None),
    )
    pipeline._versions = SimpleNamespace(
        add=AsyncMock(side_effect=add_version),
        get_by_document_and_hash=AsyncMock(return_value=None),
        next_version_number=AsyncMock(return_value=4),
    )
    pipeline._chunks = SimpleNamespace(add_many=AsyncMock(), delete_by_version=AsyncMock())

    events: list[tuple] = []
    return SimpleNamespace(
        pipeline=pipeline,
        session=session,
        storage=storage,
        embedder=embedder,
        invalidate=invalidate,
        notify=notify,
        events=events,
        progress=lambda *args: events.append(args),
    )


async def test_ingest_text_file_stores_embeds_and_indexes_in_batches(env):
    data = "\n".join(f"line {i}" for i in range(40)).encode()

    version = await env.pipeline.ingest(
        PROJECT_ID, "notes.txt", data, "  internal  ", progress_callback=env.progress
    )

    assert version.version_number == 1
    assert version.access_tag == "internal"
    assert version.content_hash == hashlib.sha256(data).hexdigest()
    assert version.size_bytes == len(data)
    assert version.storage_key == f"{PROJECT_ID}/{version.document_id}/v1-notes.txt"
    assert env.storage.uploads == [(version.storage_key, data, "text/plain")]
    assert [len(b) for b in env.embedder.batches] == [32, 8]
    chunks = env.pipeline._chunks.add_many.await_args.args[0]
    assert [c.chunk_index for c in chunks] == list(range(40))
    assert all(c.document_version_id == version.id and c.access_tag == "internal" for c in chunks)
    assert chunks[0].embedding == [float(len("line 0"))]
    assert chunks[0].chunk_metadata["locator"]["kind"] == "section"
    env.invalidate.assert_called_once_with(PROJECT_ID)
    assert env.notify.await_args.kwargs["project_id"] == PROJECT_ID
    assert "40" in env.notify.await_args.kwargs["message"]

    percents = [e[0] for e in env.events]
    assert percents == sorted(percents)
    assert env.events[-1][:2] == (100, JobStage.COMPLETED)
    assert env.events[-1][3:] == (40, 40)


async def test_ingest_empty_content_indexes_no_chunks_and_survives_notification_failure(env):
    env.notify.side_effect = RuntimeError("smtp down")

    version = await env.pipeline.ingest(PROJECT_ID, "blank.txt", b"", "public")

    assert version.version_number == 1
    env.pipeline._chunks.add_many.assert_not_awaited()
    assert env.embedder.batches == []
    assert env.session.commit.await_count == 1


async def test_ingest_rejects_blank_access_tag_before_touching_storage(env):
    with pytest.raises(ValueError, match="Access tag"):
        await env.pipeline.ingest(PROJECT_ID, "a.txt", b"x", "   ")
    assert env.storage.uploads == []


@pytest.mark.parametrize(
    "document", [None, SimpleNamespace(id=uuid.uuid4(), project_id=uuid.uuid4(), title="t")]
)
async def test_ingest_new_version_refuses_document_outside_project(env, document):
    env.pipeline._documents.get.return_value = document

    with pytest.raises(ValueError, match="No document"):
        await env.pipeline.ingest(PROJECT_ID, "a.txt", b"x", "public", document_id=uuid.uuid4())

    assert env.storage.uploads == []


async def test_ingest_identical_content_returns_existing_version(env):
    document = SimpleNamespace(id=uuid.uuid4(), project_id=PROJECT_ID, title="a.txt")
    existing = SimpleNamespace(id=uuid.uuid4())
    env.pipeline._documents.get.return_value = document
    env.pipeline._versions.get_by_document_and_hash.return_value = existing

    result = await env.pipeline.ingest(
        PROJECT_ID, "a.txt", b"x", "public", document_id=document.id, progress_callback=env.progress
    )

    assert result is existing
    env.pipeline._versions.get_by_document_and_hash.assert_awaited_once_with(
        document.id, hashlib.sha256(b"x").hexdigest()
    )
    assert env.events[-1][:2] == (100, JobStage.COMPLETED)
    assert env.storage.uploads == []
    env.session.commit.assert_not_awaited()


async def test_ingest_new_version_uses_next_number_and_parser_title_and_media(env, monkeypatch):
    document = SimpleNamespace(id=uuid.uuid4(), project_id=PROJECT_ID, title="a.md")
    env.pipeline._documents.get.return_value = document
    parsed = ParsedDocument(
        text="see /api/documents/__DOCUMENT_ID__/media/p.png",
        raw_metadata={"title": "Real Title", "author": "An"},
        media_files=[("p.png", b"img", "image/png")],
    )
    monkeypatch.setattr(pipeline_mod, "get_parser", lambda fmt: SimpleNamespace(parse=lambda b: parsed))

    version = await env.pipeline.ingest(PROJECT_ID, "a.md", b"# x", "public", document_id=document.id)

    assert version.version_number == 4
    assert document.title == "Real Title"
    assert version.doc_metadata == {"author": "An", "version": None}
    assert (f"{PROJECT_ID}/{document.id}/media/p.png", b"img", "image/png") in env.storage.uploads
    chunk = env.pipeline._chunks.add_many.await_args.args[0][0]
    assert chunk.text == f"see /api/documents/{document.id}/media/p.png"


@pytest.mark.parametrize("mode, expected_parser", [("native", "xlsx"), ("pdf", "pdf")])
async def test_ingest_xlsx_stores_pdf_rendition_and_indexes_per_mode(
    env, monkeypatch, mode, expected_parser
):
    used: list[tuple[str, bytes]] = []

    def parser_for(fmt):
        def parse(data):
            used.append((fmt, data))
            return ParsedDocument(text="[Page 2]\nhello")

        return SimpleNamespace(parse=parse)

    monkeypatch.setattr(pipeline_mod, "get_parser", parser_for)
    monkeypatch.setattr(pipeline_mod, "convert_xlsx_to_pdf", lambda data: b"%PDF-" + data)
    monkeypatch.setattr(pipeline_mod, "get_settings", lambda: SimpleNamespace(xlsx_index_mode=mode))

    version = await env.pipeline.ingest(
        PROJECT_ID, "book.xlsx", b"XL", "public", progress_callback=env.progress
    )

    assert used == [(expected_parser, b"%PDF-XL" if mode == "pdf" else b"XL")]
    assert env.storage.objects[f"{version.storage_key}.pdf"] == b"%PDF-XL"
    assert env.storage.objects[version.storage_key] == b"XL"
    locator = env.pipeline._chunks.add_many.await_args.args[0][0].chunk_metadata["locator"]
    assert locator["kind"] == ("page" if mode == "pdf" else "section")


def _version(**overrides):
    values = dict(
        id=uuid.uuid4(),
        document_id=uuid.uuid4(),
        storage_key="p/d/v1-a.txt",
        original_filename="a.txt",
        source_format="text",
        access_tag="confidential",
    )
    values.update(overrides)
    return SimpleNamespace(**values)


async def test_reindex_replaces_old_chunks_before_adding_new_ones(env):
    version = _version()
    env.storage.objects[version.storage_key] = "\n".join(f"row {i}" for i in range(33)).encode()
    env.pipeline._documents.get.return_value = SimpleNamespace(project_id=PROJECT_ID)
    order: list[str] = []
    env.pipeline._chunks.delete_by_version.side_effect = lambda *_: order.append("delete")
    env.pipeline._chunks.add_many.side_effect = lambda *_: order.append("add")

    total = await env.pipeline.reindex_version(version, progress_callback=env.progress)

    assert total == 33
    assert order == ["delete", "add"]
    env.pipeline._chunks.delete_by_version.assert_awaited_once_with(version.id)
    chunks = env.pipeline._chunks.add_many.await_args.args[0]
    assert {c.access_tag for c in chunks} == {"confidential"}
    assert [len(b) for b in env.embedder.batches] == [32, 1]
    env.invalidate.assert_called_once_with(PROJECT_ID)
    assert env.events[-1][:2] == (100, JobStage.COMPLETED)


async def test_reindex_with_no_content_only_deletes_old_chunks(env):
    version = _version()
    env.storage.objects[version.storage_key] = b""

    assert await env.pipeline.reindex_version(version) == 0

    env.pipeline._chunks.delete_by_version.assert_awaited_once_with(version.id)
    env.pipeline._chunks.add_many.assert_not_awaited()
    # The document row is gone, so the cache is invalidated globally.
    env.invalidate.assert_called_once_with(None)


async def test_reindex_xlsx_regenerates_pdf_and_detects_missing_format(env, monkeypatch):
    version = _version(source_format="", original_filename="b.xlsx", storage_key="k/b.xlsx")
    env.storage.objects[version.storage_key] = b"XL"
    monkeypatch.setattr(pipeline_mod, "convert_xlsx_to_pdf", lambda data: b"%PDF-new")
    monkeypatch.setattr(
        pipeline_mod,
        "get_parser",
        lambda fmt: SimpleNamespace(
            parse=lambda b: ParsedDocument(text="cell", media_files=[("m.png", b"i", "image/png")])
        ),
    )

    assert await env.pipeline.reindex_version(version, progress_callback=env.progress) == 1

    assert env.storage.objects["k/b.xlsx.pdf"] == b"%PDF-new"
    assert any(data == b"i" for _, data, _ in env.storage.uploads)


async def test_reindex_missing_file_without_recovery_raises(env):
    version = _version(storage_key="gone")

    with pytest.raises(RuntimeError, match="gone"):
        await env.pipeline.reindex_version(version)

    env.pipeline._chunks.delete_by_version.assert_not_awaited()


async def test_reindex_missing_file_uses_recovered_bytes(env):
    env.pipeline._try_recover_missing_version_file = AsyncMock(return_value=b"recovered text")
    version = _version(storage_key="gone")

    assert await env.pipeline.reindex_version(version) == 1

    assert env.pipeline._chunks.add_many.await_args.args[0][0].text == "recovered text"


async def test_reindex_document_sums_all_versions(env):
    env.pipeline._documents.get_with_versions.return_value = SimpleNamespace(versions=["v1", "v2"])
    env.pipeline.reindex_version = AsyncMock(side_effect=[3, 5])

    assert await env.pipeline.reindex_document(uuid.uuid4(), progress_callback=env.progress) == 8
    assert [c.args[0] for c in env.pipeline.reindex_version.await_args_list] == ["v1", "v2"]


async def test_reindex_unknown_document_raises(env):
    with pytest.raises(ValueError, match="not found"):
        await env.pipeline.reindex_document(uuid.uuid4())


# --- recovery of OpenProject-sourced files -------------------------------------


def _scalar(value):
    result = MagicMock()
    result.scalar_one_or_none.return_value = value
    return result


@pytest.fixture
def openproject(env, monkeypatch):
    client = MagicMock()
    client.fetch_single_work_package = AsyncMock(return_value=None)
    client.fetch_work_packages = AsyncMock(return_value=[])
    factory = MagicMock(return_value=client)
    monkeypatch.setattr(
        "ragapp.modules.openproject_sync.openproject_client.OpenProjectClient", factory
    )
    env.pipeline._documents.get.return_value = SimpleNamespace(project_id=PROJECT_ID)
    config = SimpleNamespace(
        base_url="http://op.test", api_key="fake", openproject_project_identifier="demo"
    )

    def use(record, cfg=config):
        env.session.execute.side_effect = [_scalar(record), _scalar(cfg)]

    return SimpleNamespace(client=client, factory=factory, use=use)


async def test_recover_work_package_prefers_its_markdown_and_reuploads(env, openproject):
    openproject.use(SimpleNamespace(work_package_id=7))
    openproject.client.fetch_single_work_package.return_value = {"markdown_content": "# WP 7"}
    version = _version()

    recovered = await env.pipeline._try_recover_missing_version_file(version)

    assert recovered == b"# WP 7"
    assert env.storage.uploads == [(version.storage_key, b"# WP 7", "text/markdown")]
    openproject.factory.assert_called_once_with("http://op.test", "fake")


async def test_recover_work_package_falls_back_to_listing_and_formats(env, openproject):
    openproject.use(SimpleNamespace(work_package_id=7))
    openproject.client.fetch_work_packages.return_value = [
        {"id": 1, "subject": "Other"},
        {"id": 7, "subject": "Pour foundation"},
    ]

    recovered = await env.pipeline._try_recover_missing_version_file(_version())

    assert "Pour foundation" in recovered.decode()
    assert "Other" not in recovered.decode()
    openproject.client.fetch_work_packages.assert_awaited_once_with("demo")


async def test_recover_work_package_gives_up_when_upstream_lost_it(env, openproject):
    openproject.use(SimpleNamespace(work_package_id=7))

    assert await env.pipeline._try_recover_missing_version_file(_version()) is None
    assert env.storage.uploads == []


async def test_recover_project_summary(env, openproject):
    openproject.use(None)
    openproject.client.fetch_work_packages.return_value = [{"id": 1, "subject": "Survey site"}]
    version = _version(original_filename="openproject_project_summary_demo.md")

    recovered = await env.pipeline._try_recover_missing_version_file(version)

    assert "Survey site" in recovered.decode()
    assert env.storage.objects[version.storage_key] == recovered


async def test_recover_project_summary_with_no_work_packages(env, openproject):
    openproject.use(SimpleNamespace(work_package_id=0))

    assert await env.pipeline._try_recover_missing_version_file(_version()) is None


async def test_recover_returns_none_for_ordinary_uploads(env, openproject):
    openproject.use(None)

    assert await env.pipeline._try_recover_missing_version_file(_version()) is None
    openproject.client.fetch_work_packages.assert_not_awaited()


async def test_recover_returns_none_without_config_document_or_on_error(env, openproject):
    openproject.use(None, cfg=None)
    assert await env.pipeline._try_recover_missing_version_file(_version()) is None

    env.session.execute.side_effect = RuntimeError("db down")
    assert await env.pipeline._try_recover_missing_version_file(_version()) is None

    env.pipeline._documents.get.return_value = None
    assert await env.pipeline._try_recover_missing_version_file(_version()) is None
    openproject.factory.assert_not_called()
