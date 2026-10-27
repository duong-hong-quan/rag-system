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


def create_app() -> FastAPI:
    configure_logging()
    settings = get_settings()

    # Security check: Prevent running in production with default JWT secret
    if settings.env == "production" and settings.auth_jwt_secret == "ragapp-tgl-solutions-secret-key-production":
        raise RuntimeError(
            "CRITICAL SECURITY CONFIGURATION ERROR: RAGAPP_AUTH_JWT_SECRET is still set to the default value in production. "
            "Please configure a strong, random secret key in your .env file."
        )

    app = FastAPI(title=settings.api_title)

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

