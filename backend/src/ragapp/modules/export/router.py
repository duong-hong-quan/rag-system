from fastapi import APIRouter

from ragapp.api.schemas.export import ExportRequest, ExportResponse
from ragapp.export.service import export_answer
from ragapp.modules.query_pipeline.citation_mapper import Citation

router = APIRouter(prefix="/export", tags=["export"])


@router.post("", response_model=ExportResponse)
async def export(request: ExportRequest) -> ExportResponse:
    citations = [Citation(**c.model_dump()) for c in request.citations]
    content = export_answer(request.query, request.answer, citations, request.format)
    return ExportResponse(content=content, format=request.format)
