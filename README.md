# Modular RAG System for Grounded, Citation-Verified Enterprise Document QA

MSE capstone implementation. Architecture and evaluation methodology are specified in [`../proposal.tex`](../proposal.tex) (thesis root, one level up); the coding implementation plan (UI/UX + main flows) is tracked as a Claude Code plan file (`zippy-napping-cosmos.md`).

## Layout

- `backend/` — Python/FastAPI service: ingestion, query rewriting, hybrid retrieval, re-ranking, grounded generation, evaluation harness.
- `frontend/` — Next.js/React/TypeScript web UI (query, citations, feedback, export).
- `infra/` — Docker Compose + Dockerfiles for local orchestration (API, Postgres+pgvector, UI).
- `eval/` — labelled evaluation dataset, generated reports, CI mini-corpus (data, not code).
- `docs/openapi/` — generated OpenAPI schema, the shared contract for frontend types and eval harness schemas.

## Status

Scaffold stage: Protocol interfaces and stub implementations are wired end-to-end (fake retrieval/generation, mock frontend API) so ingestion, retrieval, evaluation, and UI work can proceed in parallel. See open risks in the implementation plan before building real retrievers (BM25 engine choice, pgvector index type, model hosting for rewrite/re-rank).

## Local development

```bash
# Backend
cd backend
pip install -e ".[dev]"
uvicorn ragapp.main:app --reload

# Frontend
cd frontend
npm install
npm run dev

# Full stack
docker compose -f infra/docker-compose.yml up --build
```
