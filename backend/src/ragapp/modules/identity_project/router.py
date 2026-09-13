import uuid

from fastapi import APIRouter, HTTPException

from ragapp.api.deps import DbSession
from ragapp.modules.identity_project.models import Project
from ragapp.modules.identity_project.repository import ProjectRepository
from ragapp.modules.identity_project.schemas import DocumentSummaryOut, ProjectCreateRequest, ProjectOut
from ragapp.modules.ingestion.repository import DocumentRepository

router = APIRouter(prefix="/projects", tags=["projects"])


def _to_project_out(project: Project) -> ProjectOut:
    return ProjectOut(
        id=str(project.id),
        name=project.name,
        description=project.description,
        created_at=project.created_at,
    )


@router.post("", response_model=ProjectOut, status_code=201)
async def create_project(request: ProjectCreateRequest, session: DbSession) -> ProjectOut:
    repo = ProjectRepository(session)
    if await repo.get_by_name(request.name) is not None:
        raise HTTPException(status_code=409, detail=f"Project '{request.name}' already exists")
    project = await repo.add(Project(name=request.name, description=request.description))
    await session.commit()
    return _to_project_out(project)


@router.get("", response_model=list[ProjectOut])
async def list_projects(session: DbSession) -> list[ProjectOut]:
    projects = await ProjectRepository(session).list_all()
    return [_to_project_out(p) for p in projects]


@router.get("/{project_id}", response_model=ProjectOut)
async def get_project(project_id: uuid.UUID, session: DbSession) -> ProjectOut:
    project = await ProjectRepository(session).get(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Unknown project_id")
    return _to_project_out(project)


@router.get("/{project_id}/documents", response_model=list[DocumentSummaryOut])
async def list_project_documents(
    project_id: uuid.UUID, session: DbSession
) -> list[DocumentSummaryOut]:
    """One row per logical document with its latest version's metadata —
    the "document history" view for a project."""
    if await ProjectRepository(session).get(project_id) is None:
        raise HTTPException(status_code=404, detail="Unknown project_id")

    documents = await DocumentRepository(session).list_by_project(project_id)
    summaries = []
    for document in documents:
        latest = document.versions[-1] if document.versions else None
        summaries.append(
            DocumentSummaryOut(
                id=str(document.id),
                title=document.title,
                version_count=len(document.versions),
                latest_version_number=latest.version_number if latest else None,
                latest_access_tag=latest.access_tag if latest else None,
                latest_uploaded_at=latest.created_at if latest else None,
            )
        )
    return summaries
