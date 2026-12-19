import json
from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from app.core.config import Settings, get_settings
from app.core.security import verify_internal_request
from app.schemas.chat import ChatRequest
from app.services.chat import stream_chat_events


router = APIRouter(prefix="/internal/v1", tags=["chat"])


def _format_sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@router.post("/chat")
def internal_chat(
    payload: ChatRequest,
    _request_id: str = Depends(verify_internal_request),
    settings: Settings = Depends(get_settings),
) -> StreamingResponse:
    def event_generator():
        try:
            for event_name, event_data in stream_chat_events(payload, settings):
                yield _format_sse(event_name, event_data)
        except Exception as exc:
            yield _format_sse(
                "error",
                {"code": "INTERNAL_AI_ERROR", "message": f"Gagal memproses stream chat: {type(exc).__name__}"},
            )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
