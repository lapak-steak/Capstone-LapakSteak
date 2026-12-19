from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Response

from app.core.config import Settings, get_settings
from app.core.security import verify_internal_request
from app.services.predict import get_stock_model


router = APIRouter(prefix="/internal/v1", tags=["Health"])


@router.get("/health")
def get_health(
    response: Response,
    request_id: str = Depends(verify_internal_request),
    settings: Settings = Depends(get_settings),
) -> dict:
    response.headers["X-Request-Id"] = request_id
    now_wita = datetime.now(ZoneInfo(settings.business_timezone)).isoformat(timespec="seconds")
    stock = get_stock_model()
    return {
        "status": "ok",
        "service": "lapak-steak-ai",
        "model_loaded": stock is not None,
        "stock_model_version": stock[0]["model_version"] if stock else None,
        "xai_provider_configured": bool(settings.gemini_api_key or settings.groq_api_key),
        "timestamp": now_wita,
    }
