"""Readiness must gate traffic on warm models so a blue/green switch never exposes a cold slot."""

import asyncio

from fastapi.testclient import TestClient

import ragapp.main as main_module
from ragapp.core.config import get_settings


def _client(monkeypatch, *, warmup: bool, warm_ok: bool = True) -> TestClient:
    monkeypatch.setenv("RAGAPP_WARMUP_MODELS_ON_STARTUP", "true" if warmup else "false")
    get_settings.cache_clear()
    monkeypatch.setattr(main_module, "_warmup_models", lambda: warm_ok)
    return TestClient(main_module.create_app())


def test_ready_immediately_when_warmup_disabled(monkeypatch) -> None:
    with _client(monkeypatch, warmup=False) as client:
        assert client.get("/health/ready").status_code == 200
    get_settings.cache_clear()


def test_ready_after_successful_warmup(monkeypatch) -> None:
    with _client(monkeypatch, warmup=True) as client:
        for _ in range(50):
            if client.get("/health/ready").status_code == 200:
                break
            asyncio.run(asyncio.sleep(0.05))
        assert client.get("/health/ready").status_code == 200
        assert client.get("/health").status_code == 200
    get_settings.cache_clear()


def test_not_ready_when_warmup_fails(monkeypatch) -> None:
    with _client(monkeypatch, warmup=True, warm_ok=False) as client:
        asyncio.run(asyncio.sleep(0.3))
        assert client.get("/health/ready").status_code == 503
        assert client.get("/health").status_code == 200
    get_settings.cache_clear()
