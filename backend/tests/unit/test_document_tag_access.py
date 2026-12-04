"""A project member must not read, list or copy documents above their access tags."""

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.identity_project import router as projects
from ragapp.modules.identity_project.schemas import DocumentImportRequest
from ragapp.modules.ingestion import router as ingestion

PROJECT_ID = uuid.uuid4()
OTHER_PROJECT_ID = uuid.uuid4()
DOC_ID = uuid.uuid4()
VERSION_ID = uuid.uuid4()


def _user(role: str = "Member") -> UserProfile:
    return UserProfile(id="u", email="x@tgl-sol.com", name="X", role=role, domain="tgl-sol.com")


def _member(*tags: str) -> SimpleNamespace:
    return SimpleNamespace(role="Member", tags=list(tags), status="active")


def _version(tag: str) -> SimpleNamespace:
    return SimpleNamespace(
        id=VERSION_ID,
        document_id=DOC_ID,
        access_tag=tag,
        version_number=1,
        original_filename="a.xlsx",
        source_format="xlsx",
        size_bytes=1,
        created_at=None,
        storage_key="k",
        content_hash="h",
    )


def _doc(tag: str, project_id: uuid.UUID = PROJECT_ID) -> SimpleNamespace:
    return SimpleNamespace(id=DOC_ID, project_id=project_id, title="Spec", versions=[_version(tag)])


@pytest.fixture
def confidential_doc(monkeypatch: pytest.MonkeyPatch):
    doc = _doc("confidential")
    docs = SimpleNamespace(get=AsyncMock(return_value=doc))
    versions = SimpleNamespace(
        get=AsyncMock(return_value=doc.versions[0]),
        list_by_document=AsyncMock(return_value=doc.versions),
    )
    monkeypatch.setattr(ingestion, "DocumentRepository", lambda s: docs)
    monkeypatch.setattr(ingestion, "DocumentVersionRepository", lambda s: versions)
    return doc


def _as_member(monkeypatch: pytest.MonkeyPatch, module, member) -> None:
    monkeypatch.setattr(module, "check_project_membership", AsyncMock(return_value=member))


@pytest.mark.parametrize(
    "call",
    [
        lambda s, u: ingestion.download_version_file(DOC_ID, VERSION_ID, s, current_user=u),
        lambda s, u: ingestion.get_version_file_url(DOC_ID, VERSION_ID, s, current_user=u),
        lambda s, u: ingestion.get_document_media(DOC_ID, "a.png", s, u),
        lambda s, u: ingestion.get_sheet_grid(DOC_ID, VERSION_ID, s, sheet="S", current_user=u),
    ],
    ids=["file", "url", "media", "sheet-grid"],
)
async def test_member_without_the_tag_is_refused(monkeypatch, confidential_doc, call):
    _as_member(monkeypatch, ingestion, _member("public"))
    with pytest.raises(HTTPException) as exc:
        await call(MagicMock(), _user())
    assert exc.value.status_code == 403


async def test_version_list_hides_unreadable_versions(monkeypatch, confidential_doc):
    _as_member(monkeypatch, ingestion, _member("public"))
    assert await ingestion.list_versions(DOC_ID, MagicMock(), _user()) == []


async def test_tag_granted_on_membership_allows_reading(monkeypatch, confidential_doc):
    _as_member(monkeypatch, ingestion, _member("confidential"))
    allowed = await ingestion._require_document_read(
        confidential_doc, _user(), MagicMock(), tags=("confidential",)
    )
    assert allowed == {"public", "internal", "confidential"}


async def test_global_admin_is_unrestricted(monkeypatch, confidential_doc):
    _as_member(monkeypatch, ingestion, None)
    assert (
        await ingestion._require_document_read(
            confidential_doc, _user("Admin"), MagicMock(), tags=("confidential",)
        )
        is None
    )


async def test_project_document_list_hides_confidential(monkeypatch):
    docs = SimpleNamespace(list_by_project=AsyncMock(return_value=[_doc("confidential")]))
    monkeypatch.setattr(projects, "DocumentRepository", lambda s: docs)
    monkeypatch.setattr(
        projects, "ProjectRepository", lambda s: SimpleNamespace(get=AsyncMock(return_value=object()))
    )
    _as_member(monkeypatch, projects, _member("public"))
    assert await projects.list_project_documents(PROJECT_ID, MagicMock(), _user()) == []


async def test_catalog_lists_only_readable_documents(monkeypatch):
    mine = _doc("internal")
    secret = _doc("confidential")
    foreign = _doc("public", OTHER_PROJECT_ID)
    for module_path in ("ragapp.modules.ingestion.repository.DocumentRepository",):
        monkeypatch.setattr(
            module_path,
            lambda s: SimpleNamespace(list_all=AsyncMock(return_value=[mine, secret, foreign])),
        )
    monkeypatch.setattr(
        projects, "ProjectRepository", lambda s: SimpleNamespace(list_all=AsyncMock(return_value=[]))
    )
    monkeypatch.setattr(
        projects,
        "ProjectMemberRepository",
        lambda s: SimpleNamespace(
            list_project_ids_for_email=AsyncMock(return_value=[PROJECT_ID]),
            get_by_project_and_email=AsyncMock(return_value=_member("public")),
        ),
    )
    for doc in (mine, secret, foreign):
        doc.versions[0].created_at = None
    items = await projects.get_system_documents_catalog(MagicMock(), _user())
    assert [i.latest_access_tag for i in items] == ["internal"]


async def test_import_cannot_copy_an_unreadable_document(monkeypatch):
    source = _doc("confidential", OTHER_PROJECT_ID)
    monkeypatch.setattr(
        "ragapp.modules.ingestion.repository.DocumentRepository",
        lambda s: SimpleNamespace(get_with_versions=AsyncMock(return_value=source)),
    )
    _as_member(monkeypatch, projects, _member("public"))
    session = MagicMock()
    with pytest.raises(HTTPException) as exc:
        await projects.import_documents_to_project(
            PROJECT_ID, DocumentImportRequest(document_ids=[str(DOC_ID)]), session, _user()
        )
    assert exc.value.status_code == 403
    session.add.assert_not_called()
