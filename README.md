<div align="center">

# A Modular Retrieval-Augmented Generation (RAG) System for Enterprise Knowledge Question Answering in the Construction Digital Transformation Domain

**Master's thesis · FPT University · Master of Software Engineering (MSE)**

🇬🇧 English · [🇻🇳 Tiếng Việt](README.vi.md)

[![CI](https://img.shields.io/github/actions/workflow/status/duong-hong-quan/rag-system/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white)](https://github.com/duong-hong-quan/rag-system/actions/workflows/ci.yml)
[![Deploy](https://img.shields.io/github/actions/workflow/status/duong-hong-quan/rag-system/deploy.yml?label=CD&logo=githubactions&logoColor=white)](https://github.com/duong-hong-quan/rag-system/actions/workflows/deploy.yml)
[![Last commit](https://img.shields.io/github/last-commit/duong-hong-quan/rag-system?logo=git&logoColor=white)](https://github.com/duong-hong-quan/rag-system/commits)
[![Thesis](https://img.shields.io/badge/thesis-defense%202026-8A2BE2?logo=latex&logoColor=white)](docs/thesis/Thesis_Report_MSA23236_DuongHongQuan.pdf)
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
[![Unit tests](https://img.shields.io/badge/unit%20tests-674%20passing-brightgreen)](backend/tests)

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

## Impact

What the project changes for a maintainer who has to find one row in one sheet among dozens, and what it adds to practice. Every figure comes from the held-out evaluation below.

| Impact | Evidence |
|---|---|
| **Answers that can be checked at the source** | 47 of 52 answers graded correct (90.4 %); the cited passages support 51 of 54 answers. Citations open the exact sheet and cell range, page or section |
| **More correct answers than a simple RAG** | 47 against 41 of 52 for a naive dense design (+11.5 points [1.9, 23.1], p = 0.04), thanks to fusing BM25 with dense search |
| **Says so when the documents have no answer** | Declines 13 of 16 unanswerable questions and refuses only 1 of 52 answerable ones |
| **Restricted documents stay restricted** | Access tags and project are filtered *before* scoring, so text a user may not read is kept out of the prompt (covered by unit tests; no independent audit yet) |
| **Guidance for similar systems** | On this corpus the re-ranker improves ranking (MRR 0.657 → 0.771) but not the number of correct answers (47 with, 48 without), and doubles the median latency (4.98 s → 10.35 s) |
| **Runs as a real service** | Seven containerised services, CI/CD with blue/green release, bilingual web interface |

**Not measured:** time saved, user adoption, and results on other projects or document sets. With a corpus this small (84k characters), putting every document in the prompt answers as well (50 of 52); the case for retrieval here is access control, traceable citations and growth of the corpus.

## Research questions

| # | Question |
|---|---|
| RQ1 | Can a hybrid-retrieval pipeline (lexical + dense + re-rank) retrieve relevant passages from a private construction-project corpus more accurately than a keyword-only baseline? |
| RQ2 | Can grounded generation with inline citations produce answers that are faithful to the retrieved passages (RAGAs faithfulness ≥ 0.90) and correctly attributed? |
| RQ3 | What do query rewriting and re-ranking contribute to answer quality and latency, relative to a naive single-stage RAG baseline? |

## Key parameters (evaluated configuration)

| Parameter | Value |
|---|---|
| Embedding model | `BAAI/bge-m3`, 1024 dimensions, HNSW cosine index |
| Lexical retrieval | Okapi BM25, computed per project and access scope |
| Chunking | 300 tokens, structure-aware (sheet, header and cell range kept on every chunk) |
| Fusion | Weighted RRF, k = 20, weights BM25 1.0 / dense 0.5 |
| Candidates K₁ → passages to the LLM K₂ | 50 → 15 |
| Re-ranker | `BAAI/bge-reranker-v2-m3`, 20 candidates |
| Abstention threshold τ | 0.04 with the re-ranker (the thesis run used 0.51 on the old scale; same decisions). Use 0.15 when the re-ranker is off |
| Generator | `gemini-3-flash-preview` |

## Key results

### Held-out run of 6 December 2026

68 author-written questions, run once; 95 % intervals from a paired bootstrap (retrieval, RAGAs) or Wilson (proportions).

| Metric | Result | Target | Status |
|---|---|---|---|
| Recall@5 / MRR (52 answerable) | **0.855 / 0.771** | 0.85 / 0.75 | ✅ met (point estimate) |
| Recall@5 gain over BM25 (0.755 / 0.646) | +9.97 points [0.0, 20.5], p = 0.048 | +10 (original target) | ⚠️ narrowly missed |
| Faithfulness (51 answers, judge Claude Opus) | **0.988** [0.974, 0.998] | 0.90 | ✅ met |
| Answer relevancy (51 answers) | 0.760 [0.737, 0.782] | 0.85 | ⚠️ not met |
| Context precision (51 answers) | 0.764 [0.683, 0.840] | 0.80 | ⚠️ not met |
| Correct answers, human grading (one rater, not the question author) | **47 / 52** (90.4 %, [79.4, 95.8]) | 85 % | ✅ met (point estimate) |
| Answers supported by their citations | 51 / 54 (94.4 %) | — | — |
| Abstention | 13 / 16 unanswerable declined; 1 / 52 answerable refused | — | — |
| End-to-end latency, one question at a time (laptop GPU) | P50 10.35 s, P95 16.25 s; without re-ranking ≈ 5.0 s and ≈ 9.0 s (estimate) | P95 6 s (original target) | ⚠️ not met |

### Which component matters (added after the defence, 29 December 2026)

The same 52 questions answered under each configuration and graded blind by Claude, not by the human rater.

| Configuration | Correct / 52 | p vs. full pipeline |
|---|---|---|
| Full pipeline (15 passages) | 47 | — |
| No re-ranking | 48 | 0.72 |
| No query rewriting | 47 | 1.00 |
| Naive RAG (dense only) | 41 | **0.04** |
| 8 passages | 45 | 0.31 |
| 5 passages | 43 | **0.03** |
| Whole corpus in the prompt | 50 | 0.26 |

### Load and security

| Test | Result |
|---|---|
| Throughput without re-ranking (stub LLM, CPU-only desktop) | about 8 questions/s from 5 concurrent workers |
| Throughput with re-ranking (same machine) | about 1 question every 20 s, so interactive use needs a GPU or no re-ranker |
| Prompt injection | 4 of 60 attacks succeeded on real questions (0 of 12 in the original one-question test) |
| Backend unit tests | 674 passing; core modules 98.3 % statement and 93.2 % branch coverage (5 December 2026) |

Result files: [held-out run](eval/results/author_test_2026-12-06/README.md) · [post-defence analyses](eval/results/post_defense_2026-12-29/README.md) · [first load test](eval/results/phase3_2026-11-21/README.md). Datasets: [`eval/datasets/`](eval/README.md).

**Limitations:** one rater (no inter-rater agreement), five documents of one project, wide intervals with 52 questions, and retrieved passages are sent to an external LLM provider. Details are in Chapters 6 and 7 of the [thesis report](docs/thesis/Thesis_Report_MSA23236_DuongHongQuan.pdf).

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
| `docs/thesis/` | Thesis sources (`report.tex`, `Thesis_Report_MSA23236_DuongHongQuan.pdf`), defense slides, study guides |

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
| [`docs/thesis/Thesis_Report_MSA23236_DuongHongQuan.pdf`](docs/thesis/Thesis_Report_MSA23236_DuongHongQuan.pdf) | Full thesis report |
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
