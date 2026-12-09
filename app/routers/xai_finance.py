from fastapi import APIRouter, Depends, Response

from app.core.config import Settings, get_settings
from app.core.security import verify_internal_request
from app.schemas.xai_finance import XaiFinanceRequest, XaiFinanceResponse
from app.services.xai_finance import analyze_finance


router = APIRouter(prefix="/internal/v1", tags=["XAI"])


@router.post("/xai/finance", response_model=XaiFinanceResponse)
def post_xai_finance(
    payload: XaiFinanceRequest,
    response: Response,
    request_id: str = Depends(verify_internal_request),
    settings: Settings = Depends(get_settings),
) -> XaiFinanceResponse:
    response.headers["X-Request-Id"] = request_id
    return analyze_finance(payload, settings)
