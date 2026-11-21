# Modular RAG System for Grounded, Citation-Verified Enterprise Document QA

MSE capstone implementation. Thesis sources: [`docs/thesis/proposal.tex`](docs/thesis/proposal.tex), [`docs/thesis/report.tex`](docs/thesis/report.tex); audit against code: [`docs/THESIS_VS_CODE.md`](docs/THESIS_VS_CODE.md); the coding implementation plan (UI/UX + main flows) is tracked as a Claude Code plan file (`zippy-napping-cosmos.md`).

## Layout

- `backend/` — Python/FastAPI service: ingestion, query rewriting, hybrid retrieval, re-ranking, grounded generation, evaluation harness.
- `frontend/` — Next.js/React/TypeScript web UI (query, citations, feedback, export).
- `infra/` — Docker Compose + Dockerfiles for local orchestration (API, Postgres+pgvector, UI).
- `eval/` — labelled evaluation dataset, generated reports, CI mini-corpus (data, not code).
- `docs/openapi/` — generated OpenAPI schema, the shared contract for frontend types and eval harness schemas.

## Status

Implemented end to end (ingestion, hybrid retrieval, optional cross-encoder rerank, guarded
generation with citations, evaluation tooling). See `docs/EVAL_PROTOCOL.md` for how results are
produced, `docs/REPRODUCE.md` to rerun them and `docs/LEGACY_MODULE_MAP.md` for the code layout
(`modules/*` is canonical). Open work is listed in the evaluation protocol, section 3.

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
