"""Central settings. All tunables the eval harness needs to calibrate (tau, RRF k,
model names) live here so they are never hardcoded inside a pipeline stage."""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"), env_prefix="RAGAPP_", extra="ignore"
    )

    # --- API ---
    api_title: str = "Modular RAG Service"
    api_cors_origins: list[str] = ["http://localhost:3000"]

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
    # "stub" wires the fake end-to-end pipeline (plan §3b step 2) so the API
    # and frontend can be built/tested before Postgres+pgvector is running.
    retrieval_backend: Literal["stub", "hybrid"] = "stub"
    retrieval_top_k: int = 50
    rrf_k: int = 60
    hybrid_bm25_weight: float = 1.0
    hybrid_dense_weight: float = 1.0

    # --- Reranking ---
    reranker: Literal["cross_encoder", "colbert", "identity"] = "identity"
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



@lru_cache
def get_settings() -> Settings:
    return Settings()
