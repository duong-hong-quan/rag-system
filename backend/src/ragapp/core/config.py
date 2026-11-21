"""Central settings. All tunables the eval harness needs to calibrate (tau, RRF k,
model names) live here so they are never hardcoded inside a pipeline stage."""

import json
from functools import lru_cache
from typing import Any, Literal, Self

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"), env_prefix="RAGAPP_", extra="ignore"
    )

    # --- API ---
    api_title: str = "Modular RAG Service"
    api_cors_origins: str | list[str] = ["http://localhost:3000"]

    @field_validator("api_cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, v: Any) -> list[str]:
        if isinstance(v, list):
            return [str(x).strip() for x in v if str(x).strip()]
        if isinstance(v, str):
            val = v.strip()
            # Strip outer quotes if passed from shell / docker-compose
            if (val.startswith("'") and val.endswith("'")) or (
                val.startswith('"') and val.endswith('"')
            ):
                val = val[1:-1].strip()
            if not val:
                return ["*"]
            if val.startswith("[") and val.endswith("]"):
                try:
                    parsed = json.loads(val)
                    if isinstance(parsed, list):
                        return [str(x).strip() for x in parsed]
                except Exception:
                    pass
            # Comma-separated list or single origin
            return [x.strip() for x in val.split(",") if x.strip()]
        return ["http://localhost:3000"]

    # --- Persistence ---
    database_url: str = "postgresql+asyncpg://ragapp:ragapp@localhost:5432/ragapp"

    # --- Object storage (original uploaded files; S3-compatible, MinIO locally) ---
    s3_endpoint_url: str = "http://localhost:9000"
    # Only needed when the backend reaches storage via an internal hostname
    # (e.g. docker-compose's "minio:9000") that a browser can't resolve —
    # presigned URLs must be signed with a host the browser can actually hit.
    # Defaults to `s3_endpoint_url` when unset (the local-dev case, where
    # both backend and browser use localhost).
    s3_public_endpoint_url: str | None = None
    s3_access_key_id: str = "ragapp"
    s3_secret_access_key: str = "ragapp-secret"
    s3_bucket: str = "ragapp-documents"
    s3_region: str = "us-east-1"
    s3_presigned_url_expires_seconds: int = 300

    # --- External document converters ---
    gotenberg_url: str | None = None

    # --- LLM providers ---
    llm_provider: Literal["anthropic", "openai", "gemini", "stub"] = "stub"
    llm_model: str = "claude-sonnet-5"
    llm_rewrite_model: str = "claude-haiku-4-5"
    anthropic_api_key: str | None = None
    openai_api_key: str | None = None
    gemini_api_key: str | None = None

    # --- Embedding ---
    embedding_model_name: str = "sentence-transformers/all-MiniLM-L6-v2"
    embedding_dim: int = 384

    # --- Retrieval ---
    retrieval_backend: Literal["stub", "hybrid"] = "hybrid"
    retrieval_top_k: int = 50

    rrf_k: int = 60
    hybrid_bm25_weight: float = 1.0
    hybrid_dense_weight: float = 1.0

    # --- Reranking ---
    reranker: Literal["cross_encoder", "colbert", "identity"] = "identity"
    cross_encoder_model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
    rewriter: Literal["prompt", "llm", "none"] = "prompt"
    # Pipeline k policy: fixed_k=True uses retrieval_top_k/rerank_top_k exactly (eval, k-sweeps);
    # False keeps the intent-based widening used in production.
    pipeline_fixed_k: bool = False
    # Post-generation citation verification: off | lexical (free, weak) | llm (judge model).
    citation_verify: Literal["off", "lexical", "llm"] = "off"
    citation_verify_action: Literal["flag", "strip"] = "flag"
    # Corpus-specific "Master Summary" boost for aggregate-list queries (disable in eval).
    aggregate_boost_enabled: bool = True
    rerank_top_k: int = 15

    # Default set to 0.01 to match RRF score scale (~0.033 max score)
    guardrail_tau: float = 0.01

    # --- Ingestion ---
    chunk_size_tokens: int = 384
    chunk_overlap_ratio: float = 0.15
    chunking_strategy: Literal["fixed_window", "hierarchical_semantic"] = "fixed_window"

    # --- Latency budget (seconds), indicative per proposal §sequence ---
    latency_budget_p95_seconds: float = 6.0

    # --- Query Intent Classification ---
    intent_aggregate_keywords: list[str] = []
    intent_enable_zero_shot: bool = False

    # --- Authentication, JWT & Security Cookies ---
    env: Literal["development", "production", "test"] = "development"
    google_client_id: str | None = None
    google_client_secret: str | None = None
    # Dev-only default. Production refuses to start with it (see _check_production_secrets).
    auth_jwt_secret: str = "dev-only-insecure-secret-change-me"
    auth_jwt_expire_minutes: int = 15  # 15 minutes for access token
    auth_jwt_access_expire_minutes: int = 15
    auth_jwt_refresh_expire_days: int = 7
    auth_cookie_secure: bool = False
    auth_cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    auth_cookie_domain: str | None = None
    auth_allowed_domains: list[str] = ["tgl-sol.com", "tgl-sol.net"]
    auth_admin_emails: list[str] = ["admin@tgl-sol.com", "admin@tgl-sol.net"]

    # --- OpenProject Sync Remote Service ---
    # When set to an HTTP URL (e.g. "http://openproject-sync:8001" or a remote machine with a whitelisted IP),
    # the backend delegates OpenProject API calls to that service.
    openproject_sync_service_url: str | None = None


    @model_validator(mode="after")
    def _check_production_secrets(self) -> Self:
        if self.env == "production" and (
            self.auth_jwt_secret.startswith("dev-only") or len(self.auth_jwt_secret) < 32
        ):
            raise ValueError(
                "RAGAPP_AUTH_JWT_SECRET must be set to a random value of at least 32 "
                "characters when RAGAPP_ENV=production"
            )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
