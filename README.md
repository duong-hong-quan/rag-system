<div align="center">

# A Modular Retrieval-Augmented Generation (RAG) System for Enterprise Knowledge Question Answering in the Construction Digital Transformation Domain

**Master's thesis · FPT University · Master of Software Engineering (MSE)**

🇬🇧 English · [🇻🇳 Tiếng Việt](README.vi.md)

[![CI](https://img.shields.io/github/actions/workflow/status/duong-hong-quan/rag-system/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white)](https://github.com/duong-hong-quan/rag-system/actions/workflows/ci.yml)
[![Deploy](https://img.shields.io/github/actions/workflow/status/duong-hong-quan/rag-system/deploy.yml?label=CD&logo=githubactions&logoColor=white)](https://github.com/duong-hong-quan/rag-system/actions/workflows/deploy.yml)
[![Last commit](https://img.shields.io/github/last-commit/duong-hong-quan/rag-system?logo=git&logoColor=white)](https://github.com/duong-hong-quan/rag-system/commits)
[![Thesis](https://img.shields.io/badge/thesis-defense%202026-8A2BE2?logo=latex&logoColor=white)](docs/thesis/report.pdf)
[![Status](https://img.shields.io/badge/status-research%20prototype-blue)](docs/EVAL_PROTOCOL.md)

[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](backend/pyproject.toml)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](frontend/package.json)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](frontend/package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](frontend/package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%20%2B%20pgvector-4169E1?logo=postgresql&logoColor=white)](docker-compose.yml)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](docker-compose.yml)
[![Ruff](https://img.shields.io/badge/lint-ruff-D7FF64?logo=ruff&logoColor=black)](backend/pyproject.toml)
[![mypy](https://img.shields.io/badge/types-mypy-2A6DB2)](backend/pyproject.toml)

[![Recall@5](https://img.shields.io/badge/Recall%405-0.855-brightgreen)](eval/results/author_test_2026-12-06/README.md)
[![MRR](https://img.shields.io/badge/MRR-0.771-brightgreen)](eval/results/author_test_2026-12-06/README.md)
[![Faithfulness](https://img.shields.io/badge/Faithfulness-0.988-brightgreen)](eval/results/author_test_2026-12-06/README.md)
[![Prompt injection](https://img.shields.io/badge/prompt%20injection-4%2F60%20succeeded-yellow)](docs/THREAT_MODEL.md)
[![Unit tests](https://img.shields.io/badge/unit%20tests-660%20passing-brightgreen)](backend/tests)

</div>

---

## Overview

Engineers maintaining construction digital-transformation systems need answers that point to the **exact sheet, row or section** they came from. General-purpose LLMs answer fluently but cannot cite private sources and may invent details, while keyword search returns whole files.

This repository contains the implementation and evaluation harness of the thesis. It is a **modular Retrieval-Augmented Generation (RAG)** service for small, mixed-language (Vietnamese/English), spreadsheet-heavy enterprise documentation, with:

- **Hybrid retrieval**: dense vectors (pgvector) + BM25, fused with Reciprocal Rank Fusion (RRF), optional cross-encoder re-ranking.
- **Citation-grounded generation**: inline citations resolved to sheet / page / section, including rendered spreadsheet grids.
- **Permission-aware retrieval**: access-tag filtering applied *inside* the database query, plus project-level tenant isolation.
- **Abstention guardrail**: the system declines when evidence is insufficient instead of guessing.
- **Query rewriting** for multi-turn follow-ups.
- **Reproducible evaluation**: labelled benchmark, RAGAs metrics, human grading, load tests.

> The thesis was evaluated on five documents of the OPEN EX Material Order System (about 84k characters, 134 chunks) with a held-out set of 68 hand-written questions (52 answerable, 16 unanswerable), labelled before any system run. A 194-question silver set was used for development and tuning only.

## Research questions

| # | Question |
|---|---|
| RQ1 | Can a hybrid-retrieval pipeline (lexical + dense + re-rank) retrieve relevant passages from a private construction-project corpus more accurately than a keyword-only baseline? |
| RQ2 | Can grounded generation with inline citations produce answers that are faithful to the retrieved passages (RAGAs faithfulness ≥ 0.90) and correctly attributed? |
| RQ3 | What do query rewriting and re-ranking contribute to answer quality and latency, relative to a naive single-stage RAG baseline? |

## Key results (held-out set, run of 6 December 2026)

68 author-written questions; one run; 95 % intervals from a paired bootstrap (retrieval, RAGAs) or Wilson (proportions).

| Metric | Result | Target | Status |
|---|---|---|---|
| Recall@5 / MRR, hybrid + re-ranking (52 answerable) | 0.855 / 0.771 | 0.85 / 0.75 | ✅ met (point estimate) |
| vs. BM25 baseline (0.755 / 0.646) | Recall@5 +10.0 pts [0.0, 20.5], p = 0.048 | — | gain comes from the re-ranker |
| vs. naive single-stage dense RAG (0.715 / 0.607) | full pipeline 0.855 / 0.771 (+14.0 pts Recall@5) | — | answers (post-defence, 52 questions): 47 vs. 41 correct, p = 0.04 |
| Faithfulness (51 answers, judge Claude Opus) | 0.988 [0.974, 0.998] | 0.90 | ✅ met |
| Answer relevancy (51 answers) | 0.760 [0.737, 0.782] | 0.85 | ⚠️ not met |
| Context precision (51 answers) | 0.764 [0.683, 0.840] | 0.80 | ⚠️ not met |
| Abstention, τ = 0.51 (now written 0.04 after the double-sigmoid fix; same decisions) | 13 / 16 unanswerable declined; 1 / 52 answerable refused | — | — |
| Human grading (one rater, not the question author) | 47 / 52 correct (90.4 %, [79.4, 95.8]); citations support 51 / 54 answers | 85 % | ✅ met (point estimate) |
| End-to-end latency, sequential (laptop GPU) | P50 10.35 s, P95 16.25 s; ≈ 9.0 s P95 without re-ranking | — | — |
| Re-ranking on a CPU-only desktop (load test) | ≈ 20 s per question | — | needs a GPU or no re-ranker |
| Prompt-injection attempts | 4 / 60 succeeded (0 / 12 in the original one-question test) | — | 12 attacks on 5 real questions, post-defence |

Per-table result files: [`eval/results/author_test_2026-12-06/`](eval/results/author_test_2026-12-06/README.md). Datasets: [`eval/datasets/`](eval/README.md).
Limitations (a single rater, a small one-project corpus, wide intervals with 52 questions) are discussed in the thesis report.

## Architecture

```
            ┌────────────┐   upload    ┌────────────────────────────┐
            │  Next.js   │────────────▶│  Ingestion                 │
            │  frontend  │             │  convert → chunk → embed   │
            └─────┬──────┘             └─────────────┬──────────────┘
                  │ query                            ▼
                  ▼                      ┌────────────────────────┐
         ┌─────────────────┐  filter by  │ PostgreSQL + pgvector  │
         │ Query pipeline  │◀───────────▶│ MinIO (object storage) │
         │ rewrite → hybrid│ project &   └────────────────────────┘
         │ retrieve → RRF →│ access tags
         │ rerank → guard  │
         │ → generate →    │──▶ answer + resolved citations (sheet / page / section)
         │ cite            │
         └─────────────────┘
```

## Repository layout

| Path | Description |
|---|---|
| `backend/` | Python / FastAPI service: ingestion, query rewriting, hybrid retrieval, re-ranking, grounded generation, citations, auth, evaluation hooks. Modules live in `backend/src/ragapp/modules/*` |
| `frontend/` | Next.js / React / TypeScript UI: chat, citations, documents, members, settings, feedback, export. Fully bilingual (vi/en) |
| `services/openproject_sync/` | OpenProject synchronisation service |
| `infra/` | Dockerfiles and Compose files (local and production) |
| `eval/` | Datasets, metrics-only results, evaluation scripts, CI mini-corpus ([index](eval/README.md)) |
| `docs/` | Protocols, threat model, reproduction guide, OpenAPI schema |
| `docs/thesis/` | Thesis sources (`report.tex`, `report.pdf`), defense slides, study guides |

## Quick start

**Prerequisites:** Docker, or Python ≥ 3.11 + Node.js + PostgreSQL 16 with pgvector + MinIO.

```bash
cp .env.example .env        # then set an LLM API key
docker compose up -d --build
```

Or run the services separately:

```bash
# Backend
cd backend
pip install -e ".[dev]"
alembic upgrade head
uvicorn ragapp.main:app --reload

# Frontend
cd frontend
npm install
npm run dev
```

In production (`RAGAPP_ENV=production`) the API refuses to start without `RAGAPP_AUTH_JWT_SECRET` (≥ 32 characters).

## Quality checks

Run everything before pushing:

```bash
./scripts/verify-all.sh
```

| Domain | Checks |
|---|---|
| Backend | `ruff check src tests` · `mypy src` · `alembic upgrade head --sql` · `pytest tests/unit/` |
| Frontend | `npm run lint` · `npm run typecheck` · `npm run build` |

## Reproducing the evaluation

1. Install eval extras: `pip install -e ".[dev,eval]"`.
2. Use the eval settings: `RAGAPP_PIPELINE_FIXED_K=true`, `RAGAPP_AGGREGATE_BOOST_ENABLED=false`, `RAGAPP_RERANKER=cross_encoder`.
3. Follow [`docs/EVAL_PROTOCOL.md`](docs/EVAL_PROTOCOL.md); reports are written to `eval/reports/` with the git hash in their metadata.

Full steps: [`docs/REPRODUCE.md`](docs/REPRODUCE.md).

## Documentation

| Document | Purpose |
|---|---|
| [`docs/thesis/report.pdf`](docs/thesis/report.pdf) | Full thesis report |
| [`docs/EVAL_PROTOCOL.md`](docs/EVAL_PROTOCOL.md) | How each result is produced |
| [`docs/REPRODUCE.md`](docs/REPRODUCE.md) | Rerun the experiments |
| [`docs/THESIS_VS_CODE.md`](docs/THESIS_VS_CODE.md) | Earlier audit of the thesis claims against the code (historical) |
| [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) | Security threat model |
| [`docs/DATASET.md`](docs/DATASET.md) · [`docs/DATA_INTAKE.md`](docs/DATA_INTAKE.md) | Benchmark and data intake |
| [`docs/LEGACY_MODULE_MAP.md`](docs/LEGACY_MODULE_MAP.md) | Code layout (`modules/*` is canonical) |
| [`docs/VPS_DEPLOYMENT_GUIDE.md`](docs/VPS_DEPLOYMENT_GUIDE.md) | Deployment |

## Author & supervisors

- **Author:** Duong Hong Quan, Student ID MSA23236, class MSA29HCM
- **Supervisors:** Dr. Huynh Cong Viet Ngu · Dr. Le The Anh
- **Institution:** FPT University, Master of Software Engineering

## Citation

```bibtex
@mastersthesis{duong2026modularrag,
  author = {Duong, Hong Quan},
  title  = {A Modular Retrieval-Augmented Generation System for Enterprise
            Knowledge Question Answering in the Construction Digital
            Transformation Domain},
  school = {FPT University},
  year   = {2026},
  type   = {Master's thesis}
}
```

## License

No open-source license has been granted yet. The source code and thesis materials are provided for academic review; contact the author before reuse.
