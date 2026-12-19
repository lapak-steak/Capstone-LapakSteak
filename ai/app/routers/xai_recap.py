from fastapi import APIRouter, Depends, Response

from app.core.config import Settings, get_settings
from app.core.security import verify_internal_request
from app.schemas.xai_recap import XaiRecapRequest, XaiRecapResponse
from app.services.xai_recap import analyze_recap


router = APIRouter(prefix="/internal/v1", tags=["XAI"])


@router.post("/xai-recap", response_model=XaiRecapResponse)
def post_xai_recap(
    payload: XaiRecapRequest,
    response: Response,
    request_id: str = Depends(verify_internal_request),
    settings: Settings = Depends(get_settings),
) -> XaiRecapResponse:
    response.headers["X-Request-Id"] = request_id
    return analyze_recap(payload, settings)
