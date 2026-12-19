from fastapi import APIRouter, Depends, Response

from app.core.config import Settings, get_settings
from app.core.security import verify_internal_request
from app.schemas.ocr import OcrRequest, OcrResponse
from app.services.ocr import process_receipt_ocr


router = APIRouter(prefix="/internal/v1", tags=["OCR"])


@router.post("/ocr", response_model=OcrResponse)
def post_ocr(
    payload: OcrRequest,
    response: Response,
    request_id: str = Depends(verify_internal_request),
    settings: Settings = Depends(get_settings),
) -> OcrResponse:
    response.headers["X-Request-Id"] = request_id
    return process_receipt_ocr(payload, settings)
