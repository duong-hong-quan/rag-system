"""The settings page must show the running configuration, and nothing secret."""

import pytest
from fastapi.testclient import TestClient

import ragapp.main as main_module
from ragapp.core.config import Settings, get_settings
from ragapp.modules.query_pipeline.guardrail import evaluate_guardrail
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.system_config.router import build_pipeline_config


def _settings(**kw) -> Settings:
    return Settings(_env_file=None, **kw)


def test_reports_configured_values() -> None:
    config = build_pipeline_config(
        _settings(embedding_model_name="m", embedding_dim=8, rrf_k=7, reranker="identity")
    )
    assert (config.embedding_model, config.embedding_dim, config.rrf_k) == ("m", 8, 7)
    assert config.reranker_model is None
    assert config.rerank_candidates is None


@pytest.mark.parametrize(("tau", "effective"), [(0.01, False), (0.15, False), (0.5, True)])
def test_flags_a_threshold_that_cannot_reject(monkeypatch, tau: float, effective: bool) -> None:
    settings = _settings(reranker="identity", guardrail_tau=tau)
    assert build_pipeline_config(settings).guardrail_score_effective is effective

    # Cross-check against the real guardrail with the weakest possible top passage.
    monkeypatch.setattr("ragapp.core.config.get_settings", lambda: settings)
    weakest = ScoredPassage(
        passage_id="p",
        document_id="d",
        text="t",
        score=min(settings.hybrid_bm25_weight, settings.hybrid_dense_weight) / (settings.rrf_k + 1),
        access_tag="public",
        metadata={},
        source_retriever="rrf_fusion",
    )
    assert evaluate_guardrail([weakest], tau).should_abstain is effective


def test_endpoint_returns_no_secrets(monkeypatch) -> None:
    monkeypatch.setenv("RAGAPP_GEMINI_API_KEY", "super-secret-value")
    get_settings.cache_clear()
    response = TestClient(main_module.create_app()).get("/api/system/pipeline-config")
    get_settings.cache_clear()
    assert response.status_code == 200
    assert "super-secret-value" not in response.text


def test_endpoint_requires_auth_without_header_identity(monkeypatch) -> None:
    monkeypatch.setenv("RAGAPP_AUTH_ALLOW_HEADER_IDENTITY", "false")
    get_settings.cache_clear()
    response = TestClient(main_module.create_app()).get("/api/system/pipeline-config")
    get_settings.cache_clear()
    assert response.status_code == 401
