from fastapi import APIRouter, Depends, Response

from app.core.config import Settings, get_settings
from app.core.security import verify_internal_request
from app.schemas.xai_timeseries import XaiTimeseriesRequest, XaiTimeseriesResponse
from app.services.xai_timeseries import analyze_timeseries


router = APIRouter(prefix="/internal/v1", tags=["XAI"])


@router.post("/xai/timeseries", response_model=XaiTimeseriesResponse)
def post_xai_timeseries(
    payload: XaiTimeseriesRequest,
    response: Response,
    request_id: str = Depends(verify_internal_request),
    settings: Settings = Depends(get_settings),
) -> XaiTimeseriesResponse:
    response.headers["X-Request-Id"] = request_id
    return analyze_timeseries(payload, settings)
