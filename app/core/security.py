import hmac
import uuid

from fastapi import Depends, Header, Request

from app.core.config import Settings, get_settings
from app.core.errors import AppError


def verify_internal_request(
    request: Request,
    x_internal_api_key: str | None = Header(default=None),
    x_request_id: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> str:
    expected = settings.internal_api_key
    provided = (x_internal_api_key or "").strip()
    if not expected or not provided or not hmac.compare_digest(provided, expected):
        raise AppError(
            status_code=401,
            code="INVALID_INTERNAL_KEY",
            message="Header X-Internal-Api-Key tidak valid atau kosong.",
        )

    req_id = (x_request_id or "").strip() or str(uuid.uuid4())
    request.state.request_id = req_id
    return req_id
