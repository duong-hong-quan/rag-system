import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from ragapp.api.middleware.logging import RequestLoggingMiddleware
from ragapp.api.middleware.security import SecurityHeadersMiddleware
from ragapp.api.routes import health
from ragapp.core.config import get_settings
from ragapp.core.logging import configure_logging
from ragapp.modules.auth.admin_router import router as admin_router
from ragapp.modules.auth.router import router as auth_router
from ragapp.modules.conversations.router import router as conversations_router
from ragapp.modules.export.router import router as export_router
from ragapp.modules.feedback.router import router as feedback_router
from ragapp.modules.identity_project.router import router as projects_router
from ragapp.modules.ingestion.router import router as ingestion_router
from ragapp.modules.notifications.router import router as notifications_router
from ragapp.modules.openproject_sync.router import router as openproject_router
from ragapp.modules.query_pipeline.router import router as query_router
from ragapp.modules.system_config.router import router as system_config_router

logger = logging.getLogger(__name__)


def _warmup_models() -> bool:
    """Load and exercise embedder (and cross-encoder if configured) once.

    Returns True only when every model is loaded and ran one inference, so readiness
    can gate traffic on fully warm weights."""
    settings = get_settings()
    try:
        from ragapp.embedding.sbert_embedder import get_embedder

        get_embedder().embed_query("warmup")
        if settings.reranker == "cross_encoder":
            from ragapp.reranking.cross_encoder_reranker import _get_model

            model = _get_model(settings.cross_encoder_model, settings.cross_encoder_max_length)
            model.predict([("warmup", "warmup")])
        logger.info("model warmup finished")
        return True
    except Exception:
        logger.exception("model warmup failed; instance stays not-ready")
        return False


async def _run_warmup(app: FastAPI) -> None:
    app.state.models_ready = await asyncio.to_thread(_warmup_models)


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    task = None
    if get_settings().warmup_models_on_startup:
        app.state.models_ready = False
        task = asyncio.create_task(_run_warmup(app))
    else:
        app.state.models_ready = True
    yield
    if task is not None and not task.done():
        task.cancel()


def create_app() -> FastAPI:
    configure_logging()
    settings = get_settings()

    # Production JWT-secret validation lives in Settings (core/config.py) and fails at load.

    app = FastAPI(title=settings.api_title, lifespan=_lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.api_cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestLoggingMiddleware)

    # Clean API router with /api prefix
    api_router = APIRouter(prefix="/api")
    api_router.include_router(health.router)
    api_router.include_router(auth_router)
    api_router.include_router(query_router)
    api_router.include_router(conversations_router)
    api_router.include_router(projects_router)
    api_router.include_router(ingestion_router)
    api_router.include_router(openproject_router)
    api_router.include_router(feedback_router)
    api_router.include_router(export_router)
    api_router.include_router(notifications_router)
    api_router.include_router(admin_router)
    api_router.include_router(system_config_router)
    app.include_router(api_router)

    # Root routers for direct access & backward compatibility
    app.include_router(health.router)
    app.include_router(auth_router)
    app.include_router(admin_router)
    app.include_router(query_router)
    app.include_router(conversations_router)
    app.include_router(projects_router)
    app.include_router(ingestion_router)
    app.include_router(openproject_router)
    app.include_router(feedback_router)
    app.include_router(export_router)
    app.include_router(notifications_router)

    return app


app = create_app()
