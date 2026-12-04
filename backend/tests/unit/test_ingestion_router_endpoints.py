"""Document and ingest endpoints, called directly with faked repositories and storage."""

import io
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import openpyxl
import pytest
from fastapi import BackgroundTasks, HTTPException, UploadFile

from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.ingestion import jobs
from ragapp.modules.ingestion import router as r

PROJECT_ID = uuid.uuid4()
DOC_ID = uuid.uuid4()
VERSION_ID = uuid.uuid4()


def _user(role="Member", email="member@example.test"):
    return UserProfile(id="u1", email=email, name="U", role=role, domain="example.test")


class Body(io.BytesIO):
    def iter_chunks(self, chunk_size):
        while chunk := self.read(chunk_size):
            yield chunk


class FakeStorage:
    def __init__(self):
        self.objects: dict[str, tuple[bytes, str]] = {}
        self.deleted: list[str] = []
        self.presigned_url = MagicMock(return_value="https://files.example.test/signed")

    def get_object(self, key):
        data, content_type = self.objects[key]
        return Body(data), content_type

    def upload(self, key, data, content_type):
        self.objects[key] = (data, content_type)

    def delete_object(self, key):
        self.deleted.append(key)


def _version(**overrides):
    values = dict(
        id=VERSION_ID,
        document_id=DOC_ID,
        version_number=1,
        access_tag="internal",
        original_filename="Báo cáo.xlsx",
        source_format="xlsx",
        size_bytes=3,
        content_hash="abc",
        storage_key="p/d/v1.xlsx",
        created_at=datetime(2026, 1, 1, tzinfo=UTC),
    )
    values.update(overrides)
    return SimpleNamespace(**values)


@pytest.fixture
def env(monkeypatch):
    version = _version()
    doc = SimpleNamespace(id=DOC_ID, project_id=PROJECT_ID, title="Spec", versions=[version])
    docs = SimpleNamespace(
        get=AsyncMock(return_value=doc),
        get_with_versions=AsyncMock(return_value=doc),
        delete=AsyncMock(),
        list_by_project=AsyncMock(return_value=[doc]),
        list_all=AsyncMock(return_value=[doc, doc]),
    )
    versions = SimpleNamespace(
        get=AsyncMock(return_value=version),
        list_by_document=AsyncMock(return_value=[version]),
        delete=AsyncMock(),
    )
    storage = FakeStorage()
    membership = AsyncMock()
    invalidate = MagicMock()
    session = MagicMock()
    session.commit = AsyncMock()
    monkeypatch.setattr(r, "DocumentRepository", lambda s: docs)
    monkeypatch.setattr(r, "DocumentVersionRepository", lambda s: versions)
    monkeypatch.setattr(r, "get_storage", lambda: storage)
    monkeypatch.setattr(r, "check_project_membership", membership)
    monkeypatch.setattr(r, "invalidate_project_query_cache", invalidate)
    monkeypatch.setattr(jobs, "_JOBS", {})
    return SimpleNamespace(
        doc=doc,
        version=version,
        docs=docs,
        versions=versions,
        storage=storage,
        membership=membership,
        invalidate=invalidate,
        session=session,
    )


async def _read(response) -> bytes:
    return b"".join([chunk async for chunk in response.body_iterator])


def _status(excinfo) -> int:
    return excinfo.value.status_code


# --- reading documents ----------------------------------------------------------


async def test_list_versions(env):
    out = await r.list_versions(DOC_ID, env.session)

    assert [(v.id, v.version_number, v.access_tag) for v in out] == [(str(VERSION_ID), 1, "internal")]

    env.docs.get.return_value = None
    with pytest.raises(HTTPException) as exc:
        await r.list_versions(DOC_ID, env.session)
    assert _status(exc) == 404


@pytest.mark.parametrize("endpoint", ["download_version_file", "get_version_file_url", "get_sheet_grid"])
async def test_version_endpoints_reject_version_of_another_document(env, endpoint):
    kwargs = {"sheet": "S"} if endpoint == "get_sheet_grid" else {}

    with pytest.raises(HTTPException) as exc:
        await getattr(r, endpoint)(uuid.uuid4(), VERSION_ID, env.session, **kwargs)

    assert _status(exc) == 404


async def test_download_original_checks_membership_and_streams(env):
    env.storage.objects["p/d/v1.xlsx"] = (b"XLSX", "application/vnd.ms-excel")
    user = _user()

    response = await r.download_version_file(DOC_ID, VERSION_ID, env.session, current_user=user)

    assert await _read(response) == b"XLSX"
    assert response.media_type == "application/vnd.ms-excel"
    assert "attachment;" in response.headers["content-disposition"]
    assert "filename*=UTF-8''B%C3%A1o%20c%C3%A1o.xlsx" in response.headers["content-disposition"]
    assert env.membership.await_args.kwargs["project_id"] == PROJECT_ID
    assert env.membership.await_args.kwargs["action"] == "document:read"


async def test_download_denied_membership_never_reads_storage(env):
    env.membership.side_effect = HTTPException(status_code=403, detail="no")

    with pytest.raises(HTTPException) as exc:
        await r.download_version_file(DOC_ID, VERSION_ID, env.session, current_user=_user())

    assert _status(exc) == 403  # storage is empty: reading it would raise KeyError instead


@pytest.mark.parametrize(
    "filename, expected", [("a.pdf", "application/pdf"), ("a.zzz", "application/octet-stream")]
)
async def test_download_guesses_content_type_when_storage_has_none(env, filename, expected):
    env.version.original_filename = filename
    env.storage.objects["p/d/v1.xlsx"] = (b"x", "")

    response = await r.download_version_file(DOC_ID, VERSION_ID, env.session, current_user=_user())

    assert response.media_type == expected


async def test_download_missing_object_is_404(env):
    with pytest.raises(HTTPException) as exc:
        await r.download_version_file(DOC_ID, VERSION_ID, env.session, current_user=_user())

    assert _status(exc) == 404


async def test_download_pdf_rendition_uses_cached_copy(env, monkeypatch):
    convert = MagicMock()
    monkeypatch.setattr(r, "convert_xlsx_to_pdf", convert)
    env.storage.objects["p/d/v1.xlsx.pdf"] = (b"%PDF-cached", "application/pdf")

    response = await r.download_version_file(
        DOC_ID, VERSION_ID, env.session, disposition="inline", target_format="pdf", current_user=_user()
    )

    assert await _read(response) == b"%PDF-cached"
    assert response.headers["etag"] == '"abc"'
    assert response.headers["content-disposition"].startswith("inline;")
    assert response.headers["content-disposition"].endswith(".pdf")
    convert.assert_not_called()


async def test_download_pdf_rendition_converts_and_caches_on_miss(env, monkeypatch):
    monkeypatch.setattr(r, "convert_xlsx_to_pdf", lambda data: b"%PDF-" + data)
    env.storage.objects["p/d/v1.xlsx"] = (b"XL", "x")

    response = await r.download_version_file(
        DOC_ID, VERSION_ID, env.session, target_format="pdf", current_user=_user()
    )

    assert await _read(response) == b"%PDF-XL"
    assert env.storage.objects["p/d/v1.xlsx.pdf"] == (b"%PDF-XL", "application/pdf")


@pytest.mark.parametrize(
    "public_url, target_format, presigned",
    [
        ("https://s3.example.test/", None, True),
        ("https://s3.example.test", "pdf", False),
        ("http://localhost:9000", None, False),
        ("http://127.0.0.1:9000", None, False),
        (None, None, False),
    ],
)
async def test_file_url_only_presigns_for_public_storage(
    env, monkeypatch, public_url, target_format, presigned
):
    settings = SimpleNamespace(
        s3_public_endpoint_url=public_url, s3_presigned_url_expires_seconds=120
    )
    monkeypatch.setattr(r, "get_settings", lambda: settings)

    out = await r.get_version_file_url(
        DOC_ID,
        VERSION_ID,
        env.session,
        disposition="inline",
        target_format=target_format,
        current_user=_user(),
    )

    assert out.expires_in_seconds == 120
    env.membership.assert_awaited_once()
    if presigned:
        assert out.url == "https://files.example.test/signed"
        env.storage.presigned_url.assert_called_once_with(
            "p/d/v1.xlsx", "Báo cáo.xlsx", disposition="inline", expires_in=120
        )
    else:
        suffix = "&format=pdf" if target_format else ""
        assert out.url == (
            f"/api/documents/{DOC_ID}/versions/{VERSION_ID}/file?disposition=inline{suffix}"
        )
        env.storage.presigned_url.assert_not_called()


@pytest.mark.parametrize(
    "name, stored_type, expected",
    [("a.jpg", "", "image/jpeg"), ("a", "", "image/png"), ("a.png", "image/webp", "image/webp")],
)
async def test_media_is_read_from_the_documents_project_folder(env, name, stored_type, expected):
    env.storage.objects[f"{PROJECT_ID}/{DOC_ID}/media/{name}"] = (b"IMG", stored_type)

    response = await r.get_document_media(DOC_ID, name, env.session)

    assert await _read(response) == b"IMG"
    assert response.media_type == expected
    assert response.headers["cache-control"] == "private, max-age=86400"


async def test_media_missing_object_or_document_is_404(env):
    with pytest.raises(HTTPException) as exc:
        await r.get_document_media(DOC_ID, "none.png", env.session)
    assert _status(exc) == 404

    env.docs.get.return_value = None
    with pytest.raises(HTTPException) as exc:
        await r.get_document_media(DOC_ID, "none.png", env.session)
    assert exc.value.detail == "Document not found"


def _xlsx_bytes():
    wb = openpyxl.Workbook()
    wb.active.title = "Plan"
    wb.active["A1"] = "Item"
    wb.active["A2"] = "Beam"
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


async def test_sheet_grid_returns_window_and_maps_errors(env):
    env.version.id = uuid.uuid4()  # unique workbook cache key
    env.storage.objects["p/d/v1.xlsx"] = (_xlsx_bytes(), "x")

    grid = await r.get_sheet_grid(
        DOC_ID, VERSION_ID, env.session, sheet="Plan", range="A2", header_range="A1", padding=1
    )
    assert [c.value for row in grid.rows for c in row.cells] == ["Item", "Beam"]
    assert grid.header_row == 1

    with pytest.raises(HTTPException) as exc:
        await r.get_sheet_grid(
            DOC_ID, VERSION_ID, env.session, sheet="Nope", range=None, header_range=None, padding=1
        )
    assert (_status(exc), exc.value.detail) == (404, "Unknown sheet: Nope")

    env.version.id = uuid.uuid4()
    env.storage.objects.clear()
    with pytest.raises(HTTPException) as exc:
        await r.get_sheet_grid(DOC_ID, VERSION_ID, env.session, sheet="Plan")
    assert _status(exc) == 404


async def test_sheet_grid_rejects_non_spreadsheets(env):
    env.version.source_format = "pdf"

    with pytest.raises(HTTPException) as exc:
        await r.get_sheet_grid(DOC_ID, VERSION_ID, env.session, sheet="S")

    assert _status(exc) == 415


# --- deleting -------------------------------------------------------------------


async def test_delete_document_requires_admin_and_removes_files(env):
    user = _user()

    result = await r.delete_document(DOC_ID, env.session, current_user=user)

    assert result["status"] == "success"
    assert env.membership.await_args.kwargs["allowed_roles"] == r.ADMIN_ROLES
    assert "p/d/v1.xlsx" in env.storage.deleted
    env.docs.delete.assert_awaited_once_with(DOC_ID)
    env.session.commit.assert_awaited_once()
    env.invalidate.assert_called_once_with(PROJECT_ID)


async def test_delete_document_denied_deletes_nothing(env):
    env.membership.side_effect = HTTPException(status_code=403, detail="no")

    with pytest.raises(HTTPException):
        await r.delete_document(DOC_ID, env.session, current_user=_user())

    assert env.storage.deleted == []
    env.docs.delete.assert_not_awaited()


async def test_delete_unknown_document_is_404(env):
    env.docs.get_with_versions.return_value = None

    with pytest.raises(HTTPException) as exc:
        await r.delete_document(DOC_ID, env.session, current_user=_user())

    assert _status(exc) == 404


@pytest.mark.parametrize("remaining, drops_document", [(1, True), (2, False)])
async def test_delete_version(env, remaining, drops_document):
    env.versions.list_by_document.return_value = [env.version] * remaining

    await r.delete_document_version(DOC_ID, VERSION_ID, env.session, current_user=_user())

    assert "p/d/v1.xlsx" in env.storage.deleted
    assert env.docs.delete.await_count == int(drops_document)
    assert env.versions.delete.await_count == int(not drops_document)
    env.invalidate.assert_called_once_with(PROJECT_ID)


@pytest.mark.parametrize("missing", ["version", "document"])
async def test_delete_version_unknown_ids_are_404(env, missing):
    (env.versions if missing == "version" else env.docs).get.return_value = None

    with pytest.raises(HTTPException) as exc:
        await r.delete_document_version(DOC_ID, VERSION_ID, env.session, current_user=_user())

    assert _status(exc) == 404
    assert env.storage.deleted == []


# --- reindexing -----------------------------------------------------------------


async def test_reindex_endpoint_queues_job(env):
    tasks = BackgroundTasks()

    accepted = await r.reindex_document_endpoint(DOC_ID, tasks, env.session, current_user=_user())

    job = jobs.get_job(accepted.job_id)
    assert (job.filename, job.project_id, job.document_id) == ("Spec", str(PROJECT_ID), str(DOC_ID))
    assert [(t.func, t.args) for t in tasks.tasks] == [(r._run_reindex_job, (job.job_id, DOC_ID))]
    assert env.membership.await_args.kwargs["allowed_roles"] == r.EDITOR_ROLES

    env.docs.get_with_versions.return_value = None
    with pytest.raises(HTTPException) as exc:
        await r.reindex_document_endpoint(DOC_ID, tasks, env.session, current_user=_user())
    assert _status(exc) == 404


async def test_reindex_all_for_one_project(env):
    tasks = BackgroundTasks()

    out = await r.reindex_all_documents_endpoint(
        tasks, env.session, project_id=PROJECT_ID, current_user=_user()
    )

    assert len(out) == len(tasks.tasks) == 1
    env.docs.list_by_project.assert_awaited_once_with(PROJECT_ID)
    env.docs.list_all.assert_not_awaited()
    env.membership.assert_awaited_once()


async def test_reindex_all_system_wide_is_admin_only(env):
    tasks = BackgroundTasks()
    with pytest.raises(HTTPException) as exc:
        await r.reindex_all_documents_endpoint(
            tasks, env.session, project_id=None, current_user=_user()
        )
    assert _status(exc) == 403
    assert tasks.tasks == []

    out = await r.reindex_all_documents_endpoint(
        tasks, env.session, project_id=None, current_user=_user(role="Admin")
    )
    assert len(out) == 2


# --- background workers ---------------------------------------------------------


@pytest.fixture
def worker(env, monkeypatch):
    @asynccontextmanager
    async def scope():
        yield env.session

    pipeline = SimpleNamespace(ingest=AsyncMock(), reindex_document=AsyncMock())
    monkeypatch.setattr(r, "session_scope", scope)
    monkeypatch.setattr(r, "get_embedder", lambda: object())
    monkeypatch.setattr(r, "IngestionPipeline", lambda *args: pipeline)
    return pipeline


async def test_ingestion_worker_reports_progress_and_completion(worker):
    job = jobs.create_job(str(PROJECT_ID), "a.txt")
    version = SimpleNamespace(id=VERSION_ID, document_id=DOC_ID)

    async def ingest(**kwargs):
        kwargs["progress_callback"](55, jobs.JobStage.EMBEDDING, "embedding", 2, 6)
        assert (job.progress, job.stage, job.chunks_processed) == (55, jobs.JobStage.EMBEDDING, 2)
        return version

    worker.ingest.side_effect = ingest

    await r._run_ingestion(job.job_id, PROJECT_ID, "a.txt", b"x", "public", None)

    assert job.status == jobs.JobStatus.DONE
    assert (job.document_id, job.version_id, job.total_chunks) == (str(DOC_ID), str(VERSION_ID), 6)


async def test_ingestion_worker_records_failure(worker):
    job = jobs.create_job()
    worker.ingest.side_effect = ValueError("broken file")

    await r._run_ingestion(job.job_id, PROJECT_ID, "a.txt", b"x", "public", None)

    assert (job.status, job.error) == (jobs.JobStatus.FAILED, "broken file")


@pytest.mark.parametrize("during_callback", [True, False])
async def test_ingestion_worker_keeps_cancelled_state(worker, during_callback):
    job = jobs.create_job()
    reached_end = []

    async def ingest(**kwargs):
        jobs.cancel_job(job.job_id)
        if during_callback:
            kwargs["progress_callback"](60, jobs.JobStage.EMBEDDING, "x")
        reached_end.append(True)
        return SimpleNamespace(id=VERSION_ID, document_id=DOC_ID)

    worker.ingest.side_effect = ingest

    await r._run_ingestion(job.job_id, PROJECT_ID, "a.txt", b"x", "public", None)

    assert job.status == jobs.JobStatus.CANCELLED
    assert job.version_id is None
    assert bool(reached_end) is not during_callback


async def test_workers_skip_jobs_cancelled_before_start(worker):
    job = jobs.create_job()
    jobs.cancel_job(job.job_id)

    await r._run_ingestion(job.job_id, PROJECT_ID, "a.txt", b"x", "public", None)
    await r._run_reindex_job(job.job_id, DOC_ID)

    worker.ingest.assert_not_awaited()
    worker.reindex_document.assert_not_awaited()


async def test_reindex_worker_completion_failure_and_cancel(worker):
    done = jobs.create_job()

    async def reindex(document_id, progress_callback):
        progress_callback(50, jobs.JobStage.CHUNKING, "chunking", 0, 9)
        return 9

    worker.reindex_document.side_effect = reindex
    await r._run_reindex_job(done.job_id, DOC_ID)
    assert (done.status, done.progress, done.document_id) == (jobs.JobStatus.DONE, 100, str(DOC_ID))
    assert (done.total_chunks, done.chunks_processed) == (9, 9)

    failed = jobs.create_job()
    worker.reindex_document.side_effect = RuntimeError("no file")
    await r._run_reindex_job(failed.job_id, DOC_ID)
    assert failed.status == jobs.JobStatus.FAILED
    assert "no file" in failed.error

    cancelled = jobs.create_job()

    async def cancel_midway(document_id, progress_callback):
        jobs.cancel_job(cancelled.job_id)
        progress_callback(50, jobs.JobStage.CHUNKING, "chunking")

    worker.reindex_document.side_effect = cancel_midway
    await r._run_reindex_job(cancelled.job_id, DOC_ID)
    assert cancelled.status == jobs.JobStatus.CANCELLED


# --- upload and job endpoints ---------------------------------------------------


def _upload(name, data=b"content"):
    return UploadFile(file=io.BytesIO(data), filename=name)


async def test_upload_queues_ingestion(env, worker):
    tasks = BackgroundTasks()

    accepted = await r.ingest_document(
        tasks, _upload("a.txt"), PROJECT_ID, "internal", None, current_user=_user()
    )

    assert accepted.status == jobs.JobStatus.PENDING
    assert (accepted.filename, accepted.project_id) == ("a.txt", str(PROJECT_ID))
    assert tasks.tasks[0].args == (accepted.job_id, PROJECT_ID, "a.txt", b"content", "internal", None)
    assert env.membership.await_args.kwargs["action"] == "document:create"


@pytest.mark.parametrize(
    "name, data, status, detail",
    [
        ("", b"x", 400, "Missing filename"),
        ("a.exe", b"x", 400, "Unrecognized file extension"),
        ("a.txt", b"", 400, "0 byte"),
        ("a.txt", b"x" * (50 * 1024 * 1024 + 1), 413, "50MB"),
    ],
    ids=["no-name", "bad-extension", "empty", "too-large"],
)
async def test_upload_rejections_queue_nothing(env, worker, name, data, status, detail):
    tasks = BackgroundTasks()

    with pytest.raises(HTTPException) as exc:
        await r.ingest_document(
            tasks, _upload(name, data), PROJECT_ID, "public", None, current_user=_user()
        )

    assert _status(exc) == status
    assert detail in exc.value.detail
    assert tasks.tasks == []
    assert jobs.list_jobs() == []


async def test_job_listing_status_and_cancel(env):
    admin = _user(role="Admin")
    mine = jobs.create_job("p1", "a.txt")
    jobs.create_job("p2", "b.txt")

    listed = await r.list_ingestion_jobs(project_id="p1", limit=10, current_user=admin)
    assert (listed.total, listed.jobs[0].job_id) == (1, mine.job_id)
    assert (await r.get_ingestion_status(mine.job_id, admin)).filename == "a.txt"

    assert await r.cancel_ingestion_job(mine.job_id, admin) == {"status": "cancelled", "job_id": mine.job_id}
    assert (await r.get_ingestion_job_status(mine.job_id, admin)).status == jobs.JobStatus.CANCELLED

    finished = jobs.create_job()
    jobs.mark_done(finished.job_id, "d", "v")
    with pytest.raises(HTTPException) as exc:
        await r.cancel_ingestion_job(finished.job_id, admin)
    assert _status(exc) == 400

    for call in (r.cancel_ingestion_job, r.get_ingestion_job_status):
        with pytest.raises(HTTPException) as exc:
            await call("missing", admin)
        assert _status(exc) == 404
