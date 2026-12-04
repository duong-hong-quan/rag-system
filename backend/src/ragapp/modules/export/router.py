from fastapi import APIRouter, Depends

from ragapp.api.schemas.export import ExportRequest, ExportResponse
from ragapp.export.service import export_answer
from ragapp.modules.auth.schemas import UserProfile
from ragapp.modules.auth.security import get_current_user

router = APIRouter(prefix="/export", tags=["export"])


@router.post("", response_model=ExportResponse)
async def export(
    request: ExportRequest,
    current_user: UserProfile = Depends(get_current_user),
) -> ExportResponse:
    content = export_answer(request.query, request.answer, list(request.citations), request.format)
    return ExportResponse(content=content, format=request.format)
