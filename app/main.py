from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.errors import register_exception_handlers
from app.routers.chat import router as chat_router
from app.routers.health import router as health_router
from app.routers.ocr import router as ocr_router
from app.routers.predict import router as predict_router
from app.routers.xai_finance import router as xai_finance_router
from app.routers.xai_recap import router as xai_recap_router
from app.routers.xai_timeseries import router as xai_timeseries_router
from app.services.predict import get_stock_model


@asynccontextmanager
async def lifespan(_app: FastAPI):
    get_stock_model()
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="Lapak Steak AI Service (A26-CS033)",
        version="0.1.0",
        docs_url="/internal/docs",
        redoc_url=None,
        openapi_url="/internal/openapi.json",
        lifespan=lifespan,
    )

    # SEC-04: forbid direct browser access; Express proxies all requests.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[],
        allow_credentials=False,
        allow_methods=[],
        allow_headers=[],
    )

    register_exception_handlers(app)
    app.include_router(health_router)
    app.include_router(chat_router)
    app.include_router(ocr_router)
    app.include_router(predict_router)
    app.include_router(xai_finance_router)
    app.include_router(xai_recap_router)
    app.include_router(xai_timeseries_router)
    return app


app = create_app()
