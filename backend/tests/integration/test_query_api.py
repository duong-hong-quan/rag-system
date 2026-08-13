"""End-to-end against the stub pipeline (retrieval_backend=stub, llm_provider=stub
by default) — exercises the full API wiring without needing Postgres running."""

from fastapi.testclient import TestClient

from ragapp.main import app

client = TestClient(app)


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_query_returns_cited_answer():
    response = client.post(
        "/query",
        json={"query": "What does the compliance policy say?"},
        headers={"x-user-id": "demo-user"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["abstained"] is False
    assert "stage_timings_ms" in body
    assert set(body["stage_timings_ms"]) == {"rewrite", "hybrid_retrieval", "rerank", "generation"}


def test_query_rejects_unknown_user():
    response = client.post("/query", json={"query": "hi"}, headers={"x-user-id": "nobody"})
    assert response.status_code == 401
