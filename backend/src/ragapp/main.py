from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from ragapp.api.middleware.logging import RequestLoggingMiddleware
from ragapp.api.routes import export, feedback, health, ingest, query
from ragapp.core.config import get_settings
from ragapp.core.logging import configure_logging


def create_app() -> FastAPI:
    configure_logging()
    settings = get_settings()

    app = FastAPI(title=settings.api_title)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.api_cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(RequestLoggingMiddleware)

    app.include_router(health.router)
    app.include_router(query.router)
    app.include_router(ingest.router)
    app.include_router(feedback.router)
    app.include_router(export.router)

    return app


app = create_app()
