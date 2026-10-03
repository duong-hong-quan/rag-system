from fastapi import APIRouter

from ragapp.api.schemas.export import ExportRequest, ExportResponse
from ragapp.export.service import export_answer

router = APIRouter(prefix="/export", tags=["export"])


@router.post("", response_model=ExportResponse)
async def export(request: ExportRequest) -> ExportResponse:
    content = export_answer(request.query, request.answer, list(request.citations), request.format)
    return ExportResponse(content=content, format=request.format)
