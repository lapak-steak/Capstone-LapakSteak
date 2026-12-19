from fastapi import APIRouter, Depends, Response

from app.core.security import verify_internal_request
from app.schemas.predict import PredictRequest, PredictResponse
from app.services.predict import predict_stock


router = APIRouter(prefix="/internal/v1", tags=["Stock"])


@router.post("/predict", response_model=PredictResponse)
def post_predict(
    payload: PredictRequest, response: Response,
    request_id: str = Depends(verify_internal_request),
) -> PredictResponse:
    response.headers["X-Request-Id"] = request_id
    return predict_stock(payload)
