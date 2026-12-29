"""Central settings. All tunables the eval harness needs to calibrate (tau, RRF k,
model names) live here so they are never hardcoded inside a pipeline stage."""

import json
import logging
from functools import lru_cache
from typing import Any, Literal, Self

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)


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
                    logger.debug("CORS origins are not a JSON list; reading them as comma-separated", exc_info=True)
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
    # Try other Gemini models on 429/503 (production availability). Disable for evaluation so
    # every answer comes from the configured model.
    gemini_fallback: bool = True

    # --- Embedding ---
    # Multilingual (VI/JA/EN corpus). all-MiniLM-L6-v2 is English-only and truncates at 256
    # wordpieces (66 % of thesis chunks); bge-m3 handles 8k tokens. Changing the model or dim
    # needs `alembic upgrade head` + re-embedding (scripts/reindex_from_minio.py).
    embedding_model_name: str = "BAAI/bge-m3"
    # Load embedder/reranker in a background thread at startup so the first request does not
    # block the event loop (and /health) while weights load or download.
    warmup_models_on_startup: bool = False
    embedding_dim: int = 1024
    # Instruction prefixes for models that need them (e5: "query: " / "passage: "); bge-m3: none.
    embedding_query_prefix: str = ""
    embedding_passage_prefix: str = ""

    # --- Retrieval ---
    retrieval_backend: Literal["stub", "hybrid"] = "hybrid"
    retrieval_top_k: int = 50

    # Lexical side of hybrid fusion: "fts" (Postgres ts_rank) or "bm25_full" (in-memory Okapi BM25).
    hybrid_lexical: Literal["fts", "bm25_full"] = "bm25_full"
    # Selected on the dev split (thesis Phase 3, 2026-11-21): k=20, dense weight 0.5 maximised
    # Recall@5 (tie with k=60/0.3 broken by MRR). Re-tune after changing encoder or chunking.
    rrf_k: int = 20
    hybrid_bm25_weight: float = 1.0
    hybrid_dense_weight: float = 0.5

    # --- Reranking ---
    # Selected on the dev split (Phase 3): bge-reranker-v2-m3 lifted MRR 0.672 -> 0.791 and
    # Recall@5 0.843 -> 0.868. English ms-marco and mmarco-mMiniLMv2 both lowered both metrics.
    # Cost: ~20 s/query on an 8-thread CPU for 20 pairs x 512 tokens -> deploy on a GPU, or set
    # RAGAPP_RERANKER=identity where the latency budget matters more than MRR.
    reranker: Literal["cross_encoder", "colbert", "identity"] = "cross_encoder"
    cross_encoder_model: str = "BAAI/bge-reranker-v2-m3"
    # Only the fused head is re-scored (cost is linear in pairs); the tail keeps RRF order.
    rerank_candidates: int = 20
    cross_encoder_max_length: int = 512
    # Text the cross-encoder scores: the user's question ("raw") or the PromptRewriter output.
    # The rewriter strips stop words, which helps BM25 but removes context a cross-encoder uses.
    rerank_query: Literal["raw", "rewritten"] = "raw"
    # Follow-up questions: retrieve the answer's passages with the previous user turn prefixed
    # (a second retrieval and re-ranking). Abstention is still decided on the question alone.
    # The thesis' headline evaluation ran without it; set false to reproduce that configuration.
    followup_context: bool = True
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

    # Calibrated on the dev split (Phase 3) for the default bge-reranker-v2-m3: max F1 with
    # >= 90 % of answerable questions still answered (eval/results/.../tau_calibration_dev.json).
    # Scale: the cross-encoder's relevance probability in [0, 1]. The thesis run used 0.51 on an
    # older scale that applied a second sigmoid; 0.04 is the same cut-off (sigmoid(0.04) = 0.51).
    # With RAGAPP_RERANKER=identity the guard reads normalised RRF scores and needs its own tau.
    guardrail_tau: float = 0.04

    # --- Ingestion ---
    chunk_size_tokens: int = 384
    chunk_overlap_ratio: float = 0.15
    chunking_strategy: Literal["fixed_window", "hierarchical_semantic"] = "fixed_window"
    # How xlsx is indexed. "native": XlsxParser blocks (sheet names, header rows, row locators);
    # "pdf": legacy xlsx -> Gotenberg PDF -> PDF parser (loses sheet/row structure). The PDF is
    # rendered and stored for preview in both modes.
    xlsx_index_mode: Literal["native", "pdf"] = "native"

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
    # Initial password of the local "superadmin" account. Unset: the account is not created.
    # There is deliberately no default. Change it later with `python -m ragapp.modules.auth.set_password`.
    superadmin_password: str | None = None
    # Header-based identity (x-user-id / x-access-tags without a Bearer token) is a
    # development and test convenience. None = allowed unless env == "production";
    # production refuses to start with it forced on (see _check_production_secrets).
    auth_allow_header_identity: bool | None = None

    # --- OpenProject Sync Remote Service ---
    # When set to an HTTP URL (e.g. "http://openproject-sync:8001" or a remote machine with a whitelisted IP),
    # the backend delegates OpenProject API calls to that service.
    openproject_sync_service_url: str | None = None
    # TLS certificate verification for OpenProject. For a private CA, point the bundle at its
    # PEM file instead of switching verification off.
    openproject_verify_tls: bool = True
    openproject_ca_bundle: str | None = None

    @model_validator(mode="after")
    def _check_production_secrets(self) -> Self:
        if self.env == "production" and (
            self.auth_jwt_secret.startswith("dev-only") or len(self.auth_jwt_secret) < 32
        ):
            raise ValueError(
                "RAGAPP_AUTH_JWT_SECRET must be set to a random value of at least 32 "
                "characters when RAGAPP_ENV=production"
            )
        if self.env == "production" and self.superadmin_password and len(self.superadmin_password) < 12:
            raise ValueError(
                "RAGAPP_SUPERADMIN_PASSWORD must be at least 12 characters when RAGAPP_ENV=production"
            )
        if self.env == "production" and self.auth_allow_header_identity:
            raise ValueError(
                "RAGAPP_AUTH_ALLOW_HEADER_IDENTITY must not be enabled when RAGAPP_ENV=production"
            )
        return self

    @property
    def header_identity_enabled(self) -> bool:
        """Whether x-user-id / x-access-tags may identify a caller without a token."""
        if self.auth_allow_header_identity is None:
            return self.env != "production"
        return self.auth_allow_header_identity


@lru_cache
def get_settings() -> Settings:
    return Settings()
