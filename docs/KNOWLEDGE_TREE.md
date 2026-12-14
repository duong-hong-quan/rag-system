# Knowledge Tree

A living map of this repo: **why it exists, who it's for, and how it's built** — plus which
parts are real vs. stubbed. The **Directory Tree** section at the bottom is regenerated
automatically by a pre-commit hook (`.githooks/pre-commit` → `scripts/gen_knowledge_tree.py`)
whenever tracked files change — do not hand-edit anything between the `TREE:START`/`TREE:END`
markers, it will be overwritten on the next commit.

The **Business Context** and **Architecture Map** sections below are narrative/semantic and are
*not* auto-generated. When you add, remove, or substantially change a module — or when the
business requirement behind a module changes — update the relevant section by hand in the same
commit. Source of truth for the business content is the thesis proposal (`../proposal.tex`,
one level above this repo); if that document changes, re-sync this section.

## Business Context

### Problem this system solves

Organizations accumulate large private document corpora (policies, manuals, reports, contracts,
wikis) that lose value once they're too large to search effectively. Three concrete failures
motivate this project, each mapped to the module that addresses it:

- **Shallow retrieval** — keyword search returns whole documents, not the passage that actually
  answers the question, forcing users to read broadly to find a little.
  → addressed by `retrieval/hybrid_retriever.py` (BM25 + dense fusion) and `reranking/*`.
- **Untraceable answers** — a generated statement with no traceable source undermines trust and
  auditability.
  → addressed by `generation/citation_mapper.py` (maps claims to source passages) and the
  frontend `CitationCard`/`CitationSidebar` components.
- **Confidentiality risk from naive LLM use** — sending private documents to a general-purpose
  hosted chatbot risks data-residency/training-data leakage; general chatbots also hallucinate
  and can't point to an authoritative source.
  → addressed by `retrieval/access_filter.py` (permission-aware filtering) and the
  self-hostable/pluggable `llm_providers/*` design (swap providers, self-host if required).

### Stakeholders / personas

| Stakeholder | Business role | Where it shows up in code |
|---|---|---|
| End users / knowledge workers | Submit natural-language queries, consume cited answers | `frontend/src/components/chat/*`, `api/routes/query.py` |
| Content owners | Maintain/update the source corpus, define what's confidential | `ingestion/*`, `ingestion/metadata/access_tags.py` |
| IT / security administrators | Define access-control boundaries over confidential documents | `core/security.py` (currently a placeholder `demo-user`/`demo-admin` table standing in for real IAM/SSO) |
| Engineering team | Operate and extend the system | Everything else — this repo |

The `public` / `internal` / `confidential` access tags exist because **filtering must happen at
retrieval time, not post-hoc** — the proposal is explicit that even the fact a restricted
document ranked highly is itself sensitive (a ranking side-channel), so `access_filter.py`
filters *before* scoring, not after.

### Core use cases (user journeys)

| Use case | Business intent | Code path |
|---|---|---|
| Ask a question, get a cited answer | Verifiable knowledge retrieval, not blind trust | `query.py` → `query_pipeline.py` → `generation/service.py` |
| Abstain when unsure | Trustworthiness over completeness — refuse rather than fabricate | `generation/guardrail.py` (threshold `guardrail_tau`) |
| Give feedback (accept/reject/comment) | Human-in-the-loop signal for future calibration/eval | `feedback/service.py`, `api/routes/feedback.py`, `FeedbackControls.tsx` |
| Export answer + citations | Answers need to leave the chat UI and enter real workflows (reports, tickets) | `export/service.py`, `api/routes/export.py`, `ExportButton.tsx` |
| Organize documents into projects | A host organization runs more than one corpus/engagement at once; documents need a grouping unit before anything else | `persistence/models/project.py`, `api/routes/projects.py`, `ProjectSelector.tsx` |
| Ingest a new document, or a new version of one | Keep the corpus current without engineering involvement, while keeping every prior version's citations valid | `ingestion/pipeline.py`, `api/routes/ingest.py`, frontend `app/ingest/page.tsx` + `components/ingest/*` |
| View version history, view/download the original file | A citation should be checkable against the actual source file, not just the extracted text chunk | `api/routes/documents.py`, `storage/s3_storage.py`, `DocumentHistoryList.tsx` + `DocumentVersionList.tsx` |

### Domain glossary (business meaning, not just technical)

- **Grounding** — answers are derived from retrieved evidence, not the model's memory. The core
  anti-hallucination mechanism; without it, "verifiable" isn't possible.
- **Citation verification** — every claim maps back to a source passage a human can check —
  functions as an audit trail.
- **Abstention / guardrail** — declining to answer under low confidence rather than guessing;
  trades completeness for trust. Implemented but **uncalibrated** (`guardrail_tau=0.35` is a
  placeholder — see Architecture Map status table).
- **Faithfulness** (RAGAS metric, target ≥0.90) — whether generated statements are actually
  supported by retrieved text. This is the number that stands in for "won't create legal/
  compliance exposure."
- **Hallucination** — fabricated, unverifiable content; the risk the entire pipeline exists to
  suppress.
- **Hybrid retrieval / RRF (Reciprocal Rank Fusion)** — combining exact-term (BM25) and semantic
  (dense) search so both jargon-heavy queries (IDs, acronyms) and loosely-phrased ones succeed,
  merged without needing comparable score scales.

### Research questions & success metrics

| RQ | Target | Why it matters to the business case |
|---|---|---|
| RQ1 — retrieval accuracy vs. keyword baseline | Recall@5 ≥ 0.85, MRR ≥ 0.75, ≥10pp over BM25-only | Missed evidence caps every downstream stage — retrieval quality is the ceiling on answer quality |
| RQ2 — faithful, attributed generation | RAGAS faithfulness ≥ 0.90, answer relevancy ≥ 0.85, context precision ≥ 0.80 | Directly maps to "can this be trusted without legal/compliance exposure" |
| RQ3 — marginal value of rewrite/re-rank stages | P95 latency ≤ 6s | Responsiveness is an adoption requirement, not just a nicety |
| Human evaluation | ≥85% "acceptable or better," Cohen's κ ≥ 0.6, 5+ reviewers, 50+ answers | Automated metrics alone don't establish real-user trust |

**None of these are measured yet.** The dataset-building *tooling* now exists (`dataset_builder.py`
+ `build_dataset.py` — see Eval/Infra in the Architecture Map), but no real corpus has been
annotated through it and `eval/reports/` is still empty, so RQ1–RQ3 currently have no real numbers.

### Constraints with business (not just engineering) origin

- **Data confidentiality** — corpus may be confidential; design must support self-hosted/private
  deployment and must never leak documents into public model-training data. This is *why*
  `llm_providers/` is pluggable (stub/Anthropic/OpenAI/self-hosted) rather than hardcoded to one
  vendor, and *why* original files sit in self-hosted MinIO (`storage/s3_storage.py`) rather than
  a third-party SaaS file store — same S3 API, so a real cloud bucket is a config change, not a
  code change, once/if a host organization decides that tradeoff is acceptable for them.
- **No assumption of unlimited proprietary API credits** — a real budget constraint, not a
  technical preference; shapes provider choice and default-to-stub behavior.
- **Access-boundary security testing** — documents must never be returned across access
  boundaries; this is a testable requirement (`tests/unit/test_access_filter.py`), not aspirational.

### Explicit scope boundaries (and why)

Out of scope for this capstone, by design: OCR/complex tables, foundation-model training,
autonomous document authoring ("answers queries, does not replace a human writer"), deep
write-back integration into third-party enterprise tools, **enterprise SSO / full audit
compliance certification / multi-tenant billing**, and any large-scale longitudinal study across
a whole organization. Justification given: fits a 16-week capstone scope; deferred to future
work. This is *why* `core/security.py` is a placeholder table instead of real IAM — it's a
declared, justified simplification, not an oversight.

### Contribution claim

What this thesis claims as novel, in plain terms: (1) an integrated pipeline evaluated
end-to-end on a private corpus, rather than benchmarked per-stage on public datasets; (2)
permission-aware filtering built into the retrieval stage itself — "a property most RAG
pipelines do not test for"; (3) a reusable evaluation harness a host organization can re-run as
its own corpus evolves. Net claim: a system an organization can point at its own confidential
corpus and trust — retrieval that respects document permissions by construction, and answers a
user can verify against the cited source rather than take on faith.

## Architecture Map

### Request flow (query path)

```
frontend (Next.js)
  └─ queryApi.ts ──[NEXT_PUBLIC_API_MODE=live]──▶ backend/api/routes/query.py
                  ──[default: mock]────────────▶ lib/mock/mockQueryApi.ts (canned responses)

backend/api/routes/query.py
  └─ orchestration/query_pipeline.py
       ├─ rewriting/*           (query rewriting, optional)
       ├─ retrieval/*           (via orchestration/factory.py)
       │    └─ retrieval/access_filter.py   (tag-based filtering, applied before scoring)
       ├─ reranking/*           (via orchestration/factory.py)
       ├─ generation/service.py
       │    ├─ generation/prompt_builder.py
       │    ├─ generation/llm_providers/*   (via generation/llm_providers/factory.py)
       │    ├─ generation/citation_mapper.py
       │    └─ generation/guardrail.py      (abstention threshold check)
       └─ persistence/repositories/*        (chunk/document/feedback, SQLAlchemy + pgvector)
```

`orchestration/factory.py` is the single switchboard: it reads `core/config.py` settings
(`retrieval_backend`, `reranker`, `llm_provider`) and wires concrete implementations. **Default
config wires every stage to its stub/no-op implementation** — see the status table below.

### Request flow (ingest path)

```
frontend (Next.js)
  └─ ProjectSelector.tsx ──▶ projectApi.ts ──▶ POST/GET /projects
  └─ DocumentUploadForm.tsx ──▶ ingestApi.ts ──▶ POST /ingest (project_id, access_tag, document_id?)

api/routes/ingest.py  (202 Accepted, runs in a FastAPI BackgroundTask)
  └─ ingestion/pipeline.py
       ├─ document_id omitted -> new Document (v1); document_id set -> new DocumentVersion on it
       ├─ parsers/* -> chunking/* -> embedding/sbert_embedder.py
       ├─ storage/s3_storage.py.upload()   (original bytes -> MinIO/S3, key stored on DocumentVersion)
       └─ persistence: Project -> Document -> DocumentVersion -> Chunk (chunks reference the version)

ingestion/jobs.py tracks status in-memory; frontend polls GET /ingest/{job_id} until done/failed,
then re-fetches GET /projects/{id}/documents (the "document history" list).

Viewing/downloading: DocumentVersionList.tsx -> documentApi.ts -> GET /documents/{id}/versions/
{version_id}/url?disposition=inline|attachment -> a presigned MinIO/S3 URL (see
storage/s3_storage.py's dual-endpoint handling for why docker-compose sets a public vs. internal
MinIO hostname) -> browser fetches the file directly from storage, not proxied through the API.
```

### Backend layers

| Layer | Path | Responsibility |
|---|---|---|
| API | `backend/src/ragapp/api/` | FastAPI routes (`query`, `ingest`, `projects`, `documents`, `feedback`, `export`, `health`), request/response schemas, middleware (structured logging) |
| Orchestration | `backend/src/ragapp/orchestration/` | `factory.py` builds the pipeline from config; `query_pipeline.py` runs rewrite → retrieve → filter → rerank → generate |
| Ingestion | `backend/src/ragapp/ingestion/` | `pipeline.py` (project/document/version-aware, uploads original bytes to `storage/`) — Parsers (pdf/docx/markdown/text) → chunkers (`fixed_window` real, `hierarchical_semantic` unimplemented) → metadata/access-tag extraction → `jobs.py` (in-memory job status, carries `document_id`+`version_id`) |
| Object storage | `backend/src/ragapp/storage/s3_storage.py` | Original uploaded files, S3-compatible (MinIO locally). Postgres only stores the object key. Two-endpoint design: backend uploads via an internal hostname, presigned view/download URLs are signed with a browser-reachable public hostname |
| Embedding | `backend/src/ragapp/embedding/` | `sbert_embedder.py` — Sentence-Transformers embedder, real |
| Retrieval | `backend/src/ragapp/retrieval/` | `bm25_retriever.py`, `dense_retriever.py`, `hybrid_retriever.py` (real, need Postgres+pgvector), `stub_retriever.py` (default, canned), `access_filter.py` (real, filters before scoring) |
| Reranking | `backend/src/ragapp/reranking/` | `cross_encoder_reranker.py` (real), `colbert_reranker.py` (`NotImplementedError`, falls back to identity), `identity_reranker.py` (default, no-op) |
| Generation | `backend/src/ragapp/generation/` | `prompt_builder.py`, `citation_mapper.py`, `guardrail.py` (abstention check, **uncalibrated** `guardrail_tau`), `llm_providers/` (`anthropic_provider.py`, `openai_provider.py` real; `stub_provider.py` default, canned) |
| Rewriting | `backend/src/ragapp/rewriting/` | `prompt_rewriter.py`, `llm_rewriter.py` — query rewriting before retrieval |
| Persistence | `backend/src/ragapp/persistence/` | `db.py` (async SQLAlchemy engine/session + `session_scope()` for scripts), `models/` (`project` → `document` (logical) → `document_version` (one per upload, holds content_hash/access_tag/storage_key) → `chunk` (references a version, not the logical document) — plus `feedback`, `eval_record`), `repositories/` (real queries incl. `cosine_distance`) |
| Security | `backend/src/ragapp/core/security.py` | `resolve_caller_identity()` — **hardcoded** `demo-user`/`demo-admin` table keyed off `X-User-Id` header; stand-in for real SSO/IAM |
| Feedback / Export | `backend/src/ragapp/feedback/`, `backend/src/ragapp/export/` | Thin services backing the corresponding API routes |
| Evaluation | `backend/src/ragapp/evaluation/` | `harness.py` (CLI, only `stub` retriever wired), `dataset_builder.py` (real retriever → annotator candidate pool, see Eval/Infra), `retrieval_metrics.py` (Recall@k, MRR — real), `ragas_eval.py` (real, unrun against non-stub generation), `human_eval/` (rubric + Cohen's kappa) |
| Telemetry | `backend/src/ragapp/telemetry/` | `metrics.py`, `tracing.py` |

### Frontend layers

| Path | Responsibility |
|---|---|
| `frontend/src/app/` | Next.js App Router entry — `page.tsx` (chat) and `ingest/page.tsx` (document upload), both under the shared `layout.tsx` |
| `frontend/src/components/chat/` | Query input, answer panel, citation sidebar/card, confidence badge, abstention notice, feedback controls, conversation history |
| `frontend/src/components/ingest/` | Document upload form (project + optional "new version of an existing document" picker), per-job status badge, access-tag badge — the UI for `POST /ingest` + polling `GET /ingest/{job_id}` |
| `frontend/src/components/projects/` | `ProjectSelector` (pick/create a project), `DocumentHistoryList` (per-project logical-document list, expandable), `DocumentVersionList` (per-document version rows with View/Download) |
| `frontend/src/components/ui/` | Design-system primitives (Button, Card, Badge, Tooltip, Skeleton, Textarea, Select, Avatar, Divider) |
| `frontend/src/lib/api/queryApi.ts` | Real `fetch`-based client to backend `/query`, `/feedback`. Gated by `NEXT_PUBLIC_API_MODE`, **defaults to mock** |
| `frontend/src/lib/api/ingestApi.ts` | Real `fetch`-based client to backend `/ingest` (multipart upload + job-status poll). Same `NEXT_PUBLIC_API_MODE` gate, **defaults to mock** |
| `frontend/src/lib/api/projectApi.ts` | Real `fetch`-based client to `/projects`, `/projects/{id}/documents`. Same gate, **defaults to mock** |
| `frontend/src/lib/api/documentApi.ts` | Real `fetch`-based client to `/documents/{id}/versions` + the presigned `/url` endpoint. Same gate, **defaults to mock** |
| `frontend/src/lib/mock/mockQueryApi.ts` | Canned chat responses for frontend-only dev; also what `e2e/` tests run against |
| `frontend/src/lib/mock/mockIngestApi.ts` | Canned ingestion jobs that progress pending→running→done (or →failed for a filename containing "fail") on a timer; on "done", registers the document/version into `mockProjectApi`'s store |
| `frontend/src/lib/mock/mockProjectApi.ts` | In-memory mock projects/documents/versions — the single source of truth the other mock modules read/write through |
| `frontend/src/lib/mock/mockDocumentApi.ts` | Mock version list + `blob:` URL for View/Download (deliberately not `data:` — Chrome blocks `window.open()` on data: URLs, an anti-phishing restriction; blob: behaves like the real https:// S3 URL it stands in for) |
| `frontend/src/lib/theme/` | Theme tokens + provider (light/dark) |

### Eval / Infra

| Path | Responsibility |
|---|---|
| `backend/src/ragapp/evaluation/dataset_builder.py` | Step 1 of the labelling protocol: `generate-candidates` runs a real retriever against the ingested corpus and writes a bounded per-query candidate pool for annotators to judge. Needs a live DB (run via `python -m ragapp.evaluation.dataset_builder`) |
| `eval/datasets/build_dataset.py` | Steps 2-4: pure-Python `merge` (two annotator files → agreement/Cohen's κ + disagreements.jsonl) and `finalize` (→ final `queries.jsonl`). **Tooling is implemented; no real corpus has been annotated through it yet** — running it end-to-end still requires ingesting a real corpus and two+ human annotators |
| `eval/datasets/queries_seed.example.jsonl` | Format example for step 1's input: raw sampled queries (no labels yet) |
| `eval/datasets/queries.jsonl` | 2 hand-written placeholder query/answer pairs (stub passage IDs, not from the real pipeline above) |
| `eval/ci_mini_corpus/` | Small regression-guard corpus for CI smoke tests, not a representative eval sample |
| `eval/reports/` | Empty — no real evaluation run has ever produced output here |
| `infra/docker/`, `infra/docker-compose.yml` | Backend + frontend Dockerfiles, compose for local stack |
| `infra/ci/README.md` | Placeholder; real CI lives in `.github/workflows/ci.yml` |
| `.github/workflows/ci.yml` | Backend lint/mypy/pytest+coverage, eval-harness smoke run (`--retriever stub`), frontend lint/typecheck/build. No e2e, no RAGAS, no real-DB test |

### Stub vs. real status (default config = fully canned)

| Stage | Default (stub/mock) | Real implementation | Enable via |
|---|---|---|---|
| Retrieval | `StubRetriever` — 2 hardcoded passages | `BM25Retriever` / `DenseRetriever` / `HybridRetriever` | `RAGAPP_RETRIEVAL_BACKEND=bm25\|dense\|hybrid` + live Postgres+pgvector |
| Reranking | `IdentityReranker` — passthrough | `CrossEncoderReranker` (real) / `ColBERTReranker` (unimplemented) | `RAGAPP_RERANKER=cross_encoder` |
| Generation | `StubLLMProvider` — canned text | `AnthropicProvider` / `OpenAIProvider` | `RAGAPP_LLM_PROVIDER=anthropic\|openai` + API key |
| Frontend API (chat) | `mockQueryApi.ts` | `queryApi.ts` real fetch client | `NEXT_PUBLIC_API_MODE=live` |
| Frontend API (ingest/projects/documents) | `mockIngestApi.ts` / `mockProjectApi.ts` / `mockDocumentApi.ts` | real fetch clients | `NEXT_PUBLIC_API_MODE=live` |

**Object storage has no stub.** Unlike retrieval/reranking/generation, ingest always writes the
original file to S3/MinIO (`storage/s3_storage.py`) — there's no canned fallback, so `docker
compose up minio` (or an equivalent S3-compatible endpoint) must be reachable for any ingest to
succeed at all, even against `retrieval_backend=stub`.

See prior conversation / project history for the full incomplete-parts inventory; this table
tracks only the routing logic, not every open TODO.

## Directory Tree

Auto-generated — do not edit by hand.

<!-- TREE:START -->
```
.
├── .agents/
│   └── skills/
│       └── security-audit/
│           └── SKILL.md
├── .claude/
│   └── worktrees/
│       └── security-scan/
│           ├── .agents/
│           │   └── skills/
│           │       └── security-audit/
│           │           └── SKILL.md
│           ├── .githooks/
│           │   └── pre-commit
│           ├── .github/
│           │   └── workflows/
│           │       ├── ci.yml
│           │       └── deploy.yml
│           ├── backend/
│           │   ├── alembic/
│           │   │   ├── versions/
│           │   │   │   ├── 0001_initial.py
│           │   │   │   ├── 0002_projects_and_versions.py
│           │   │   │   ├── 0003_conversations_and_chat_messages.py
│           │   │   │   ├── 0004_add_project_id_to_conversations.py
│           │   │   │   ├── 0005_openproject_tables.py
│           │   │   │   ├── 0006_project_members.py
│           │   │   │   ├── 0007_openproject_wireguard_conf.py
│           │   │   │   ├── 0008_op_sync_cascade.py
│           │   │   │   ├── 0009_chunks_fts_gin_index.py
│           │   │   │   ├── 0010_notifications.py
│           │   │   │   ├── 0011_chunk_metadata.py
│           │   │   │   ├── 0012_users_and_audit_logs.py
│           │   │   │   ├── 0013_system_settings.py
│           │   │   │   ├── 0014_resource_policies.py
│           │   │   │   ├── 0015_add_created_by_email.py
│           │   │   │   ├── 0016_access_tags_table.py
│           │   │   │   ├── 0017_refresh_tokens_table.py
│           │   │   │   └── 0018_embedding_dim_hnsw.py
│           │   │   ├── env.py
│           │   │   └── script.py.mako
│           │   ├── src/
│           │   │   └── ragapp/
│           │   │       ├── api/
│           │   │       │   ├── middleware/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── logging.py
│           │   │       │   │   └── security.py
│           │   │       │   ├── routes/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   └── health.py
│           │   │       │   ├── schemas/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── export.py
│           │   │       │   │   ├── feedback.py
│           │   │       │   │   └── query.py
│           │   │       │   ├── __init__.py
│           │   │       │   └── deps.py
│           │   │       ├── core/
│           │   │       │   ├── __init__.py
│           │   │       │   ├── config.py
│           │   │       │   ├── db.py
│           │   │       │   ├── logging.py
│           │   │       │   ├── policy_engine.py
│           │   │       │   ├── rbac.py
│           │   │       │   └── security.py
│           │   │       ├── embedding/
│           │   │       │   ├── __init__.py
│           │   │       │   ├── base.py
│           │   │       │   └── sbert_embedder.py
│           │   │       ├── evaluation/
│           │   │       │   ├── human_eval/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── kappa.py
│           │   │       │   │   ├── rubric.py
│           │   │       │   │   └── sampler.py
│           │   │       │   ├── __init__.py
│           │   │       │   ├── ablations.py
│           │   │       │   ├── abstention.py
│           │   │       │   ├── citation_eval.py
│           │   │       │   ├── dataset_builder.py
│           │   │       │   ├── dataset_tools.py
│           │   │       │   ├── ground_check.py
│           │   │       │   ├── harness.py
│           │   │       │   ├── ingest_corpus.py
│           │   │       │   ├── injection_eval.py
│           │   │       │   ├── make_report.py
│           │   │       │   ├── ragas_eval.py
│           │   │       │   ├── ragas_run.py
│           │   │       │   ├── resolve_gold.py
│           │   │       │   ├── retrieval_metrics.py
│           │   │       │   ├── run_experiments.py
│           │   │       │   ├── stats.py
│           │   │       │   └── synthesize_queries.py
│           │   │       ├── export/
│           │   │       │   ├── __init__.py
│           │   │       │   └── service.py
│           │   │       ├── feedback/
│           │   │       │   ├── __init__.py
│           │   │       │   └── service.py
│           │   │       ├── generation/
│           │   │       │   ├── __init__.py
│           │   │       │   ├── guardrail.py
│           │   │       │   └── service.py
│           │   │       ├── modules/
│           │   │       │   ├── auth/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── admin_router.py
│           │   │       │   │   ├── cookies.py
│           │   │       │   │   ├── models.py
│           │   │       │   │   ├── repository.py
│           │   │       │   │   ├── router.py
│           │   │       │   │   ├── schemas.py
│           │   │       │   │   ├── security.py
│           │   │       │   │   ├── security_repository.py
│           │   │       │   │   ├── seed.py
│           │   │       │   │   └── set_password.py
│           │   │       │   ├── citations/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── formatter.py
│           │   │       │   │   ├── locator.py
│           │   │       │   │   ├── mapper.py
│           │   │       │   │   ├── schemas.py
│           │   │       │   │   ├── sheet_grid.py
│           │   │       │   │   └── verifier.py
│           │   │       │   ├── conversations/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── access.py
│           │   │       │   │   ├── models.py
│           │   │       │   │   ├── repository.py
│           │   │       │   │   ├── router.py
│           │   │       │   │   └── schemas.py
│           │   │       │   ├── export/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   └── router.py
│           │   │       │   ├── feedback/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   └── router.py
│           │   │       │   ├── generation/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── anthropic_provider.py
│           │   │       │   │   ├── base.py
│           │   │       │   │   ├── factory.py
│           │   │       │   │   ├── gemini_provider.py
│           │   │       │   │   ├── openai_provider.py
│           │   │       │   │   ├── prompt_builder.py
│           │   │       │   │   └── stub_provider.py
│           │   │       │   ├── identity_project/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── models.py
│           │   │       │   │   ├── repository.py
│           │   │       │   │   ├── router.py
│           │   │       │   │   └── schemas.py
│           │   │       │   ├── ingestion/
│           │   │       │   │   ├── chunking/
│           │   │       │   │   │   ├── base.py
│           │   │       │   │   │   ├── fixed_window.py
│           │   │       │   │   │   ├── hierarchical_semantic.py
│           │   │       │   │   │   └── structure_aware.py
│           │   │       │   │   ├── converters/
│           │   │       │   │   │   ├── __init__.py
│           │   │       │   │   │   └── excel_to_pdf.py
│           │   │       │   │   ├── metadata/
│           │   │       │   │   │   ├── __init__.py
│           │   │       │   │   │   ├── access_tags.py
│           │   │       │   │   │   └── extractor.py
│           │   │       │   │   ├── parsers/
│           │   │       │   │   │   ├── base.py
│           │   │       │   │   │   ├── docx_parser.py
│           │   │       │   │   │   ├── markdown_parser.py
│           │   │       │   │   │   ├── pdf_parser.py
│           │   │       │   │   │   ├── registry.py
│           │   │       │   │   │   ├── text_parser.py
│           │   │       │   │   │   ├── xlsx_layout.py
│           │   │       │   │   │   └── xlsx_parser.py
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── ir.py
│           │   │       │   │   ├── jobs.py
│           │   │       │   │   ├── models.py
│           │   │       │   │   ├── pipeline.py
│           │   │       │   │   ├── repository.py
│           │   │       │   │   ├── router.py
│           │   │       │   │   └── schemas.py
│           │   │       │   ├── notifications/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── models.py
│           │   │       │   │   ├── repository.py
│           │   │       │   │   ├── router.py
│           │   │       │   │   └── schemas.py
│           │   │       │   ├── openproject_sync/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── formatter.py
│           │   │       │   │   ├── jobs.py
│           │   │       │   │   ├── models.py
│           │   │       │   │   ├── openproject_client.py
│           │   │       │   │   ├── router.py
│           │   │       │   │   ├── scheduler.py
│           │   │       │   │   ├── schemas.py
│           │   │       │   │   └── sync_service.py
│           │   │       │   ├── query_pipeline/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── cache.py
│           │   │       │   │   ├── citation_mapper.py
│           │   │       │   │   ├── guardrail.py
│           │   │       │   │   ├── intent_classifier.py
│           │   │       │   │   ├── pipeline.py
│           │   │       │   │   ├── router.py
│           │   │       │   │   └── schemas.py
│           │   │       │   └── retrieval/
│           │   │       │       ├── __init__.py
│           │   │       │       ├── access_filter.py
│           │   │       │       ├── base.py
│           │   │       │       ├── bm25_retriever.py
│           │   │       │       ├── dense_retriever.py
│           │   │       │       ├── fusion.py
│           │   │       │       ├── hybrid_retriever.py
│           │   │       │       ├── lexical_bm25.py
│           │   │       │       ├── lexical_factory.py
│           │   │       │       ├── models.py
│           │   │       │       ├── passage_factory.py
│           │   │       │       ├── repository.py
│           │   │       │       ├── stub_retriever.py
│           │   │       │       └── tokenizer.py
│           │   │       ├── orchestration/
│           │   │       │   ├── __init__.py
│           │   │       │   └── factory.py
│           │   │       ├── persistence/
│           │   │       │   ├── models/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   ├── chunk.py
│           │   │       │   │   ├── conversation.py
│           │   │       │   │   ├── document.py
│           │   │       │   │   ├── document_version.py
│           │   │       │   │   ├── eval_record.py
│           │   │       │   │   ├── feedback.py
│           │   │       │   │   └── project.py
│           │   │       │   ├── repositories/
│           │   │       │   │   ├── __init__.py
│           │   │       │   │   └── feedback_repo.py
│           │   │       │   ├── __init__.py
│           │   │       │   └── db.py
│           │   │       ├── reranking/
│           │   │       │   ├── __init__.py
│           │   │       │   ├── base.py
│           │   │       │   ├── colbert_reranker.py
│           │   │       │   ├── cross_encoder_reranker.py
│           │   │       │   └── identity_reranker.py
│           │   │       ├── rewriting/
│           │   │       │   ├── __init__.py
│           │   │       │   ├── base.py
│           │   │       │   ├── llm_rewriter.py
│           │   │       │   └── prompt_rewriter.py
│           │   │       ├── storage/
│           │   │       │   ├── __init__.py
│           │   │       │   └── s3_storage.py
│           │   │       ├── telemetry/
│           │   │       │   ├── __init__.py
│           │   │       │   ├── metrics.py
│           │   │       │   └── tracing.py
│           │   │       ├── testing/
│           │   │       │   ├── __init__.py
│           │   │       │   └── live_e2e_server.py
│           │   │       ├── __init__.py
│           │   │       └── main.py
│           │   ├── tests/
│           │   │   ├── integration/
│           │   │   │   ├── __init__.py
│           │   │   │   ├── test_conversations_api.py
│           │   │   │   ├── test_live_e2e_harness.py
│           │   │   │   └── test_query_api.py
│           │   │   └── unit/
│           │   │       ├── __init__.py
│           │   │       ├── test_access_filter.py
│           │   │       ├── test_auth.py
│           │   │       ├── test_auth_tokens_and_security.py
│           │   │       ├── test_bm25_cache.py
│           │   │       ├── test_chunk_and_document_repositories.py
│           │   │       ├── test_chunking_edges.py
│           │   │       ├── test_citation_formatting.py
│           │   │       ├── test_citation_mapper.py
│           │   │       ├── test_citation_verifier.py
│           │   │       ├── test_config_security.py
│           │   │       ├── test_content_disposition.py
│           │   │       ├── test_cross_encoder_head.py
│           │   │       ├── test_dataset_tools.py
│           │   │       ├── test_document_tag_access.py
│           │   │       ├── test_endpoint_auth.py
│           │   │       ├── test_eval_stats.py
│           │   │       ├── test_excel_pdf_engines.py
│           │   │       ├── test_excel_to_pdf.py
│           │   │       ├── test_fixed_window_chunker.py
│           │   │       ├── test_followup_context.py
│           │   │       ├── test_fusion.py
│           │   │       ├── test_gemini_fallback_switch.py
│           │   │       ├── test_gemini_provider.py
│           │   │       ├── test_guardrail.py
│           │   │       ├── test_header_identity.py
│           │   │       ├── test_health_ready.py
│           │   │       ├── test_human_eval_sampler.py
│           │   │       ├── test_ingestion_jobs.py
│           │   │       ├── test_ingestion_pipeline_flow.py
│           │   │       ├── test_ingestion_router_endpoints.py
│           │   │       ├── test_injection_eval.py
│           │   │       ├── test_intent_classifier.py
│           │   │       ├── test_lexical_factory.py
│           │   │       ├── test_llm_provider_adapters.py
│           │   │       ├── test_make_report.py
│           │   │       ├── test_notifications.py
│           │   │       ├── test_openproject_sync.py
│           │   │       ├── test_parsers_and_job_tracker.py
│           │   │       ├── test_pdf_docx_structure.py
│           │   │       ├── test_pipeline_k_policy.py
│           │   │       ├── test_policy_resource.py
│           │   │       ├── test_project_permissions.py
│           │   │       ├── test_project_tags_and_members.py
│           │   │       ├── test_prompt_rewriter.py
│           │   │       ├── test_query_cache_and_resilience.py
│           │   │       ├── test_query_router_flow.py
│           │   │       ├── test_query_scope.py
│           │   │       ├── test_rerank_query.py
│           │   │       ├── test_resolve_gold_and_ground_check.py
│           │   │       ├── test_retrievers_and_tokenizer.py
│           │   │       ├── test_sbert_embedder_prefix.py
│           │   │       ├── test_security_hardening.py
│           │   │       ├── test_sheet_grid.py
│           │   │       ├── test_superadmin_auth.py
│           │   │       ├── test_xlsx_index_mode.py
│           │   │       ├── test_xlsx_layout.py
│           │   │       ├── test_xlsx_media_extraction.py
│           │   │       ├── test_xlsx_parser.py
│           │   │       └── test_xlsx_xml_safety.py
│           │   ├── .env.example
│           │   ├── alembic.ini
│           │   └── pyproject.toml
│           ├── docs/
│           │   ├── openapi/
│           │   │   └── README.md
│           │   ├── thesis/
│           │   │   ├── figures/
│           │   │   │   ├── fpt_logo.png
│           │   │   │   ├── ui_abstain.png
│           │   │   │   ├── ui_abstain_crop.png
│           │   │   │   ├── ui_chat_citation.png
│           │   │   │   └── ui_chat_citation_crop.png
│           │   │   ├── DEFENSE_SLIDES.pptx
│           │   │   ├── PRESENTATION_OUTLINE.md
│           │   │   ├── STUDY_GUIDE.md
│           │   │   ├── STUDY_GUIDE.pdf
│           │   │   ├── STUDY_GUIDE_DEEP.md
│           │   │   ├── STUDY_GUIDE_DEEP.pdf
│           │   │   ├── proposal.tex
│           │   │   ├── report.pdf
│           │   │   └── report.tex
│           │   ├── CODING_RULES.md
│           │   ├── DATASET.md
│           │   ├── DATA_INTAKE.md
│           │   ├── EVAL_PROTOCOL.md
│           │   ├── KNOWLEDGE_TREE.md
│           │   ├── LEGACY_MODULE_MAP.md
│           │   ├── REPRODUCE.md
│           │   ├── THESIS_VS_CODE.md
│           │   ├── THREAT_MODEL.md
│           │   └── VPS_DEPLOYMENT_GUIDE.md
│           ├── eval/
│           │   ├── ci_mini_corpus/
│           │   │   ├── README.md
│           │   │   └── sample_policy.md
│           │   ├── datasets/
│           │   │   ├── annotations/
│           │   │   │   ├── GUIDELINES.md
│           │   │   │   ├── test_annotator1_claude-opus-5.5.jsonl
│           │   │   │   └── test_annotator2_human.jsonl
│           │   │   ├── authoring/
│           │   │   │   └── author_silver.py
│           │   │   ├── build_dataset.py
│           │   │   ├── corpus_manifest.json
│           │   │   ├── dev.jsonl
│           │   │   ├── injection_cases.jsonl
│           │   │   ├── queries.jsonl
│           │   │   ├── queries_seed.example.jsonl
│           │   │   ├── queries_silver.jsonl
│           │   │   ├── rq2_sample20.jsonl
│           │   │   └── test.jsonl
│           │   ├── loadtest/
│           │   │   └── locustfile.py
│           │   ├── reports/
│           │   │   └── .gitkeep
│           │   ├── results/
│           │   │   └── phase3_2026-11-21/
│           │   │       ├── scripts/
│           │   │       │   ├── diag_rewrite.py
│           │   │       │   ├── dump_candidates.py
│           │   │       │   ├── probe.py
│           │   │       │   ├── probe2.py
│           │   │       │   ├── rerank_dev.sh
│           │   │       │   ├── rerank_gpu.py
│           │   │       │   └── sweep_native.sh
│           │   │       ├── README.md
│           │   │       ├── abstention_test.json
│           │   │       ├── bge_sweep_k60_wd0.7.json
│           │   │       ├── bge_sweep_k60_wd1.0.json
│           │   │       ├── diag_rewrite_dev.txt
│           │   │       ├── failure_analysis_dev_hybrid.json
│           │   │       ├── final_test_rerank.json
│           │   │       ├── human_answer_ratings.json
│           │   │       ├── ingest.json
│           │   │       ├── latency_sequential.json
│           │   │       ├── load_pipeline_norerank.json
│           │   │       ├── load_pipeline_rerank.json
│           │   │       ├── minilm_sweep_k20_wd0.5.json
│           │   │       ├── minilm_sweep_k20_wd1.0.json
│           │   │       ├── minilm_sweep_k60_wd0.2.json
│           │   │       ├── minilm_sweep_k60_wd0.3.json
│           │   │       ├── minilm_sweep_k60_wd0.5.json
│           │   │       ├── minilm_sweep_k60_wd1.0.json
│           │   │       ├── native_dev_k20_wd0.5.json
│           │   │       ├── native_dev_k20_wd1.0.json
│           │   │       ├── native_dev_k60_wd0.3.json
│           │   │       ├── native_dev_k60_wd0.5.json
│           │   │       ├── native_dev_k60_wd0.7.json
│           │   │       ├── native_dev_k60_wd1.0.json
│           │   │       ├── native_resolve_dev.json
│           │   │       ├── native_resolve_test.json
│           │   │       ├── native_test_final.json
│           │   │       ├── rerank_dev_bge-reranker-v2-m3.json
│           │   │       ├── rerank_dev_mmarco-mMiniLMv2-L12-H384-v1.json
│           │   │       ├── resolve_gold.json
│           │   │       ├── retrieval_dev.json
│           │   │       ├── retrieval_test.json
│           │   │       ├── review_agreement.json
│           │   │       ├── rq2_claude_judge.json
│           │   │       └── tau_calibration_dev.json
│           │   └── scripts/
│           │       ├── claim_evidence.py
│           │       ├── export_results.py
│           │       ├── load_pipeline.py
│           │       ├── make_review_sheets.py
│           │       ├── review_agreement.py
│           │       ├── rq2_claude_judgments.py
│           │       └── rq2_daily.sh
│           ├── frontend/
│           │   ├── e2e/
│           │   │   ├── helpers/
│           │   │   │   └── ui-audit.ts
│           │   │   ├── auth-and-startup.spec.ts
│           │   │   ├── chat-and-citations.spec.ts
│           │   │   ├── documents-and-ingest.spec.ts
│           │   │   ├── ingest-to-rag.live.spec.ts
│           │   │   ├── members-and-admin.spec.ts
│           │   │   ├── rbac-route-guards.spec.ts
│           │   │   ├── resilience-and-ux.spec.ts
│           │   │   └── shell-theme-i18n.spec.ts
│           │   ├── public/
│           │   │   ├── vendor/
│           │   │   │   └── pdfjs/
│           │   │   │       └── pdf.worker.min.mjs
│           │   │   ├── logo-icon.svg
│           │   │   └── logo.svg
│           │   ├── src/
│           │   │   ├── app/
│           │   │   │   ├── admin/
│           │   │   │   │   └── page.tsx
│           │   │   │   ├── chat/
│           │   │   │   │   └── page.tsx
│           │   │   │   ├── documents/
│           │   │   │   │   └── page.tsx
│           │   │   │   ├── ingest/
│           │   │   │   │   └── page.tsx
│           │   │   │   ├── login/
│           │   │   │   │   └── page.tsx
│           │   │   │   ├── members/
│           │   │   │   │   └── page.tsx
│           │   │   │   ├── playground/
│           │   │   │   │   └── page.tsx
│           │   │   │   ├── settings/
│           │   │   │   │   └── page.tsx
│           │   │   │   ├── error.tsx
│           │   │   │   ├── favicon.ico
│           │   │   │   ├── layout.tsx
│           │   │   │   ├── not-found.tsx
│           │   │   │   └── page.tsx
│           │   │   ├── hooks/
│           │   │   │   ├── useChatQuery.ts
│           │   │   │   ├── useConversations.ts
│           │   │   │   └── useProjects.ts
│           │   │   ├── i18n/
│           │   │   │   └── i18n.ts
│           │   │   ├── lib/
│           │   │   │   └── theme/
│           │   │   │       ├── AntdProvider.tsx
│           │   │   │       ├── ThemeProvider.tsx
│           │   │   │       └── tokens.ts
│           │   │   ├── modules/
│           │   │   │   ├── auth/
│           │   │   │   │   ├── api/
│           │   │   │   │   │   └── authApi.ts
│           │   │   │   │   ├── store/
│           │   │   │   │   │   └── authSlice.ts
│           │   │   │   │   └── types.ts
│           │   │   │   ├── chat/
│           │   │   │   │   ├── api/
│           │   │   │   │   │   └── queryApi.ts
│           │   │   │   │   ├── components/
│           │   │   │   │   │   ├── AbstentionNotice.tsx
│           │   │   │   │   │   ├── ConfidenceBadge.tsx
│           │   │   │   │   │   ├── ExportButton.tsx
│           │   │   │   │   │   ├── FeedbackControls.tsx
│           │   │   │   │   │   ├── MessageActions.tsx
│           │   │   │   │   │   ├── QueryInput.tsx
│           │   │   │   │   │   └── TabularSnippetViewer.tsx
│           │   │   │   │   └── hooks/
│           │   │   │   │       └── useChatQuery.ts
│           │   │   │   ├── citations/
│           │   │   │   │   ├── components/
│           │   │   │   │   │   ├── CitationBadges.tsx
│           │   │   │   │   │   ├── CitationCard.tsx
│           │   │   │   │   │   ├── CitationMarker.tsx
│           │   │   │   │   │   ├── CitationPanel.tsx
│           │   │   │   │   │   ├── CitationPreviewModal.tsx
│           │   │   │   │   │   ├── ExportBundleModal.tsx
│           │   │   │   │   │   ├── PdfPreview.tsx
│           │   │   │   │   │   ├── SheetPreview.tsx
│           │   │   │   │   │   ├── SnippetMarkdown.tsx
│           │   │   │   │   │   └── SnippetTable.tsx
│           │   │   │   │   ├── hooks/
│           │   │   │   │   │   └── useSourceFileActions.ts
│           │   │   │   │   ├── highlight.ts
│           │   │   │   │   ├── markers.ts
│           │   │   │   │   ├── normalizeCitation.ts
│           │   │   │   │   └── registry.ts
│           │   │   │   ├── conversations/
│           │   │   │   │   ├── api/
│           │   │   │   │   │   └── conversationApi.ts
│           │   │   │   │   ├── components/
│           │   │   │   │   │   ├── ConversationHistory.tsx
│           │   │   │   │   │   └── ConversationListItem.tsx
│           │   │   │   │   ├── hooks/
│           │   │   │   │   │   └── useConversations.ts
│           │   │   │   │   └── store/
│           │   │   │   │       └── conversationSlice.ts
│           │   │   │   ├── ingest/
│           │   │   │   │   ├── api/
│           │   │   │   │   │   └── ingestApi.ts
│           │   │   │   │   └── components/
│           │   │   │   │       ├── AccessTagBadge.tsx
│           │   │   │   │       ├── DocumentUploadForm.tsx
│           │   │   │   │       └── JobStatusBadge.tsx
│           │   │   │   ├── members/
│           │   │   │   │   └── api/
│           │   │   │   │       └── membersApi.ts
│           │   │   │   ├── notifications/
│           │   │   │   │   ├── api/
│           │   │   │   │   │   └── notificationsApi.ts
│           │   │   │   │   └── components/
│           │   │   │   │       └── NotificationPopover.tsx
│           │   │   │   ├── openproject/
│           │   │   │   │   ├── api/
│           │   │   │   │   │   └── openprojectApi.ts
│           │   │   │   │   ├── components/
│           │   │   │   │   │   └── OpenProjectSyncCard.tsx
│           │   │   │   │   └── hooks/
│           │   │   │   │       └── useOpenProjectSync.ts
│           │   │   │   ├── projects/
│           │   │   │   │   ├── api/
│           │   │   │   │   │   ├── documentApi.ts
│           │   │   │   │   │   └── projectApi.ts
│           │   │   │   │   ├── components/
│           │   │   │   │   │   ├── DocumentHistoryList.tsx
│           │   │   │   │   │   ├── DocumentVersionList.tsx
│           │   │   │   │   │   ├── ProjectDropdown.tsx
│           │   │   │   │   │   ├── ProjectModal.tsx
│           │   │   │   │   │   └── ProjectSelector.tsx
│           │   │   │   │   ├── hooks/
│           │   │   │   │   │   ├── useProjectRole.ts
│           │   │   │   │   │   └── useProjects.ts
│           │   │   │   │   └── store/
│           │   │   │   │       └── projectSlice.ts
│           │   │   │   └── shared/
│           │   │   │       ├── api/
│           │   │   │       │   ├── client.ts
│           │   │   │       │   ├── config.ts
│           │   │   │       │   └── mockHandler.ts
│           │   │   │       ├── auth/
│           │   │   │       │   ├── PermissionContext.tsx
│           │   │   │       │   └── permissions.ts
│           │   │   │       ├── components/
│           │   │   │       │   ├── ui/
│           │   │   │       │   │   ├── Avatar.tsx
│           │   │   │       │   │   ├── Badge.tsx
│           │   │   │       │   │   ├── Button.tsx
│           │   │   │       │   │   ├── Card.tsx
│           │   │   │       │   │   ├── Divider.tsx
│           │   │   │       │   │   ├── Select.tsx
│           │   │   │       │   │   ├── Skeleton.tsx
│           │   │   │       │   │   ├── Textarea.tsx
│           │   │   │       │   │   └── Tooltip.tsx
│           │   │   │       │   ├── AppLoadingScreen.tsx
│           │   │   │       │   ├── AppShell.tsx
│           │   │   │       │   ├── Breadcrumb.tsx
│           │   │   │       │   ├── Can.tsx
│           │   │   │       │   ├── PageAccessGuard.tsx
│           │   │   │       │   ├── Sidebar.tsx
│           │   │   │       │   ├── ThemeToggle.tsx
│           │   │   │       │   └── TopBar.tsx
│           │   │   │       ├── i18n/
│           │   │   │       │   ├── locales/
│           │   │   │       │   │   ├── en.json
│           │   │   │       │   │   └── vi.json
│           │   │   │       │   └── i18n.ts
│           │   │   │       ├── store/
│           │   │   │       │   ├── store.ts
│           │   │   │       │   └── uiSlice.ts
│           │   │   │       ├── theme/
│           │   │   │       │   ├── AntdProvider.tsx
│           │   │   │       │   ├── ThemeProvider.tsx
│           │   │   │       │   └── tokens.ts
│           │   │   │       └── types/
│           │   │   │           └── api.ts
│           │   │   ├── store/
│           │   │   │   ├── conversationSlice.ts
│           │   │   │   ├── projectSlice.ts
│           │   │   │   ├── store.ts
│           │   │   │   └── uiSlice.ts
│           │   │   ├── styles/
│           │   │   │   ├── globals.css
│           │   │   │   └── tokens.css
│           │   │   └── types/
│           │   │       └── markdown.d.ts
│           │   ├── .env.example
│           │   ├── AGENTS.md
│           │   ├── CLAUDE.md
│           │   ├── eslint.config.mjs
│           │   ├── next-env.d.ts
│           │   ├── next.config.mjs
│           │   ├── package-lock.json
│           │   ├── package.json
│           │   ├── playwright.config.ts
│           │   ├── playwright.live.config.ts
│           │   ├── postcss.config.mjs
│           │   ├── tailwind.config.ts
│           │   └── tsconfig.json
│           ├── infra/
│           │   ├── ci/
│           │   │   ├── README.md
│           │   │   └── thesis-eval.yml
│           │   ├── docker/
│           │   │   ├── upstreams/
│           │   │   │   ├── backend.conf
│           │   │   │   └── frontend.conf
│           │   │   ├── backend.Dockerfile
│           │   │   ├── frontend.Dockerfile
│           │   │   └── nginx.conf
│           │   ├── scripts/
│           │   │   ├── deploy.sh
│           │   │   ├── setup-vps.sh
│           │   │   └── setup-wireguard.sh
│           │   ├── docker-compose.prod.yml
│           │   └── docker-compose.yml
│           ├── scripts/
│           │   ├── gen_knowledge_tree.py
│           │   ├── reindex_from_minio.py
│           │   └── verify-all.sh
│           ├── services/
│           │   └── openproject_sync/
│           │       ├── Dockerfile
│           │       ├── README.md
│           │       ├── docker-compose.standalone.yml
│           │       ├── formatter.py
│           │       ├── main.py
│           │       ├── openproject_client.py
│           │       ├── pyproject.toml
│           │       ├── requirements.txt
│           │       └── schemas.py
│           ├── .dockerignore
│           ├── .env.example
│           ├── .env.production.example
│           ├── .gitignore
│           ├── AGENTS.md
│           ├── GEMINI.md
│           ├── README.md
│           └── docker-compose.yml
├── .githooks/
│   └── pre-commit
├── .github/
│   └── workflows/
│       ├── ci.yml
│       └── deploy.yml
├── backend/
│   ├── alembic/
│   │   ├── versions/
│   │   │   ├── 0001_initial.py
│   │   │   ├── 0002_projects_and_versions.py
│   │   │   ├── 0003_conversations_and_chat_messages.py
│   │   │   ├── 0004_add_project_id_to_conversations.py
│   │   │   ├── 0005_openproject_tables.py
│   │   │   ├── 0006_project_members.py
│   │   │   ├── 0007_openproject_wireguard_conf.py
│   │   │   ├── 0008_op_sync_cascade.py
│   │   │   ├── 0009_chunks_fts_gin_index.py
│   │   │   ├── 0010_notifications.py
│   │   │   ├── 0011_chunk_metadata.py
│   │   │   ├── 0012_users_and_audit_logs.py
│   │   │   ├── 0013_system_settings.py
│   │   │   ├── 0014_resource_policies.py
│   │   │   ├── 0015_add_created_by_email.py
│   │   │   ├── 0016_access_tags_table.py
│   │   │   ├── 0017_refresh_tokens_table.py
│   │   │   └── 0018_embedding_dim_hnsw.py
│   │   ├── env.py
│   │   └── script.py.mako
│   ├── src/
│   │   └── ragapp/
│   │       ├── api/
│   │       │   ├── middleware/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── logging.py
│   │       │   │   └── security.py
│   │       │   ├── routes/
│   │       │   │   ├── __init__.py
│   │       │   │   └── health.py
│   │       │   ├── schemas/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── export.py
│   │       │   │   ├── feedback.py
│   │       │   │   └── query.py
│   │       │   ├── __init__.py
│   │       │   └── deps.py
│   │       ├── core/
│   │       │   ├── __init__.py
│   │       │   ├── config.py
│   │       │   ├── db.py
│   │       │   ├── logging.py
│   │       │   ├── policy_engine.py
│   │       │   ├── rbac.py
│   │       │   └── security.py
│   │       ├── embedding/
│   │       │   ├── __init__.py
│   │       │   ├── base.py
│   │       │   └── sbert_embedder.py
│   │       ├── evaluation/
│   │       │   ├── human_eval/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── kappa.py
│   │       │   │   ├── rubric.py
│   │       │   │   └── sampler.py
│   │       │   ├── __init__.py
│   │       │   ├── ablations.py
│   │       │   ├── abstention.py
│   │       │   ├── citation_eval.py
│   │       │   ├── dataset_builder.py
│   │       │   ├── dataset_tools.py
│   │       │   ├── ground_check.py
│   │       │   ├── harness.py
│   │       │   ├── ingest_corpus.py
│   │       │   ├── injection_eval.py
│   │       │   ├── make_report.py
│   │       │   ├── ragas_eval.py
│   │       │   ├── ragas_run.py
│   │       │   ├── resolve_gold.py
│   │       │   ├── retrieval_metrics.py
│   │       │   ├── run_experiments.py
│   │       │   ├── stats.py
│   │       │   └── synthesize_queries.py
│   │       ├── export/
│   │       │   ├── __init__.py
│   │       │   └── service.py
│   │       ├── feedback/
│   │       │   ├── __init__.py
│   │       │   └── service.py
│   │       ├── generation/
│   │       │   ├── __init__.py
│   │       │   ├── guardrail.py
│   │       │   └── service.py
│   │       ├── modules/
│   │       │   ├── auth/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── admin_router.py
│   │       │   │   ├── cookies.py
│   │       │   │   ├── models.py
│   │       │   │   ├── repository.py
│   │       │   │   ├── router.py
│   │       │   │   ├── schemas.py
│   │       │   │   ├── security.py
│   │       │   │   ├── security_repository.py
│   │       │   │   └── seed.py
│   │       │   ├── citations/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── formatter.py
│   │       │   │   ├── locator.py
│   │       │   │   ├── mapper.py
│   │       │   │   ├── schemas.py
│   │       │   │   ├── sheet_grid.py
│   │       │   │   └── verifier.py
│   │       │   ├── conversations/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── models.py
│   │       │   │   ├── repository.py
│   │       │   │   ├── router.py
│   │       │   │   └── schemas.py
│   │       │   ├── export/
│   │       │   │   ├── __init__.py
│   │       │   │   └── router.py
│   │       │   ├── feedback/
│   │       │   │   ├── __init__.py
│   │       │   │   └── router.py
│   │       │   ├── generation/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── anthropic_provider.py
│   │       │   │   ├── base.py
│   │       │   │   ├── factory.py
│   │       │   │   ├── gemini_provider.py
│   │       │   │   ├── openai_provider.py
│   │       │   │   ├── prompt_builder.py
│   │       │   │   └── stub_provider.py
│   │       │   ├── identity_project/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── models.py
│   │       │   │   ├── repository.py
│   │       │   │   ├── router.py
│   │       │   │   └── schemas.py
│   │       │   ├── ingestion/
│   │       │   │   ├── chunking/
│   │       │   │   │   ├── base.py
│   │       │   │   │   ├── fixed_window.py
│   │       │   │   │   ├── hierarchical_semantic.py
│   │       │   │   │   └── structure_aware.py
│   │       │   │   ├── converters/
│   │       │   │   │   ├── __init__.py
│   │       │   │   │   └── excel_to_pdf.py
│   │       │   │   ├── metadata/
│   │       │   │   │   ├── __init__.py
│   │       │   │   │   ├── access_tags.py
│   │       │   │   │   └── extractor.py
│   │       │   │   ├── parsers/
│   │       │   │   │   ├── base.py
│   │       │   │   │   ├── docx_parser.py
│   │       │   │   │   ├── markdown_parser.py
│   │       │   │   │   ├── pdf_parser.py
│   │       │   │   │   ├── registry.py
│   │       │   │   │   ├── text_parser.py
│   │       │   │   │   ├── xlsx_layout.py
│   │       │   │   │   └── xlsx_parser.py
│   │       │   │   ├── __init__.py
│   │       │   │   ├── ir.py
│   │       │   │   ├── jobs.py
│   │       │   │   ├── models.py
│   │       │   │   ├── pipeline.py
│   │       │   │   ├── repository.py
│   │       │   │   ├── router.py
│   │       │   │   └── schemas.py
│   │       │   ├── notifications/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── models.py
│   │       │   │   ├── repository.py
│   │       │   │   ├── router.py
│   │       │   │   └── schemas.py
│   │       │   ├── openproject_sync/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── formatter.py
│   │       │   │   ├── jobs.py
│   │       │   │   ├── models.py
│   │       │   │   ├── openproject_client.py
│   │       │   │   ├── router.py
│   │       │   │   ├── scheduler.py
│   │       │   │   ├── schemas.py
│   │       │   │   └── sync_service.py
│   │       │   ├── query_pipeline/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── cache.py
│   │       │   │   ├── citation_mapper.py
│   │       │   │   ├── guardrail.py
│   │       │   │   ├── intent_classifier.py
│   │       │   │   ├── pipeline.py
│   │       │   │   ├── router.py
│   │       │   │   └── schemas.py
│   │       │   ├── retrieval/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── access_filter.py
│   │       │   │   ├── base.py
│   │       │   │   ├── bm25_retriever.py
│   │       │   │   ├── dense_retriever.py
│   │       │   │   ├── fusion.py
│   │       │   │   ├── hybrid_retriever.py
│   │       │   │   ├── lexical_bm25.py
│   │       │   │   ├── lexical_factory.py
│   │       │   │   ├── models.py
│   │       │   │   ├── passage_factory.py
│   │       │   │   ├── repository.py
│   │       │   │   ├── stub_retriever.py
│   │       │   │   └── tokenizer.py
│   │       │   └── system_config/
│   │       │       ├── __init__.py
│   │       │       └── router.py
│   │       ├── orchestration/
│   │       │   ├── __init__.py
│   │       │   └── factory.py
│   │       ├── persistence/
│   │       │   ├── models/
│   │       │   │   ├── __init__.py
│   │       │   │   ├── chunk.py
│   │       │   │   ├── conversation.py
│   │       │   │   ├── document.py
│   │       │   │   ├── document_version.py
│   │       │   │   ├── eval_record.py
│   │       │   │   ├── feedback.py
│   │       │   │   └── project.py
│   │       │   ├── repositories/
│   │       │   │   ├── __init__.py
│   │       │   │   └── feedback_repo.py
│   │       │   ├── __init__.py
│   │       │   └── db.py
│   │       ├── reranking/
│   │       │   ├── __init__.py
│   │       │   ├── base.py
│   │       │   ├── colbert_reranker.py
│   │       │   ├── cross_encoder_reranker.py
│   │       │   └── identity_reranker.py
│   │       ├── rewriting/
│   │       │   ├── __init__.py
│   │       │   ├── base.py
│   │       │   ├── llm_rewriter.py
│   │       │   └── prompt_rewriter.py
│   │       ├── storage/
│   │       │   ├── __init__.py
│   │       │   └── s3_storage.py
│   │       ├── telemetry/
│   │       │   ├── __init__.py
│   │       │   ├── metrics.py
│   │       │   └── tracing.py
│   │       ├── testing/
│   │       │   ├── __init__.py
│   │       │   └── live_e2e_server.py
│   │       ├── __init__.py
│   │       └── main.py
│   ├── tests/
│   │   ├── integration/
│   │   │   ├── __init__.py
│   │   │   ├── test_conversations_api.py
│   │   │   ├── test_live_e2e_harness.py
│   │   │   └── test_query_api.py
│   │   └── unit/
│   │       ├── __init__.py
│   │       ├── test_access_filter.py
│   │       ├── test_auth.py
│   │       ├── test_auth_tokens_and_security.py
│   │       ├── test_citation_mapper.py
│   │       ├── test_citation_verifier.py
│   │       ├── test_config_security.py
│   │       ├── test_cross_encoder_head.py
│   │       ├── test_dataset_tools.py
│   │       ├── test_eval_stats.py
│   │       ├── test_excel_to_pdf.py
│   │       ├── test_fixed_window_chunker.py
│   │       ├── test_fusion.py
│   │       ├── test_gemini_fallback_switch.py
│   │       ├── test_gemini_provider.py
│   │       ├── test_guardrail.py
│   │       ├── test_header_identity.py
│   │       ├── test_health_ready.py
│   │       ├── test_human_eval_sampler.py
│   │       ├── test_ingestion_jobs.py
│   │       ├── test_injection_eval.py
│   │       ├── test_intent_classifier.py
│   │       ├── test_lexical_factory.py
│   │       ├── test_make_report.py
│   │       ├── test_notifications.py
│   │       ├── test_openproject_sync.py
│   │       ├── test_pdf_docx_structure.py
│   │       ├── test_pipeline_config_endpoint.py
│   │       ├── test_pipeline_k_policy.py
│   │       ├── test_policy_resource.py
│   │       ├── test_project_permissions.py
│   │       ├── test_project_tags_and_members.py
│   │       ├── test_prompt_rewriter.py
│   │       ├── test_query_cache_and_resilience.py
│   │       ├── test_rerank_query.py
│   │       ├── test_resolve_gold_and_ground_check.py
│   │       ├── test_sbert_embedder_prefix.py
│   │       ├── test_sheet_grid.py
│   │       ├── test_superadmin_auth.py
│   │       ├── test_xlsx_index_mode.py
│   │       ├── test_xlsx_layout.py
│   │       └── test_xlsx_parser.py
│   ├── .env.example
│   ├── alembic.ini
│   └── pyproject.toml
├── docs/
│   ├── openapi/
│   │   └── README.md
│   ├── thesis/
│   │   ├── defense-slides/
│   │   │   ├── slides/
│   │   │   │   ├── ablate.html
│   │   │   │   ├── abst.html
│   │   │   │   ├── agenda.html
│   │   │   │   ├── arch.html
│   │   │   │   ├── chunk.html
│   │   │   │   ├── concl.html
│   │   │   │   ├── corpus.html
│   │   │   │   ├── cover.html
│   │   │   │   ├── ctx.html
│   │   │   │   ├── fragas.html
│   │   │   │   ├── fretr.html
│   │   │   │   ├── gold.html
│   │   │   │   ├── guard.html
│   │   │   │   ├── human.html
│   │   │   │   ├── impact.html
│   │   │   │   ├── ingest.html
│   │   │   │   ├── latency.html
│   │   │   │   ├── pipe.html
│   │   │   │   ├── ragas.html
│   │   │   │   ├── results.html
│   │   │   │   ├── retr.html
│   │   │   │   ├── rq.html
│   │   │   │   ├── smart.html
│   │   │   │   └── thanks.html
│   │   │   ├── README.md
│   │   │   ├── deck.css
│   │   │   └── deck.json
│   │   ├── figures/
│   │   │   ├── fpt_logo.png
│   │   │   ├── ui_abstain.png
│   │   │   ├── ui_abstain_crop.png
│   │   │   ├── ui_chat_citation.png
│   │   │   └── ui_chat_citation_crop.png
│   │   ├── DEFENSE_RISKS.md
│   │   ├── DEFENSE_SLIDES.pptx
│   │   ├── NEW_HELDOUT_PLAN.md
│   │   ├── PLAN_PROPOSAL_TARGETS.md
│   │   ├── PRESENTATION_OUTLINE.md
│   │   ├── PROPOSAL_CHANGE_REQUEST.md
│   │   ├── RA_SOAT_PROPOSAL.md
│   │   ├── STUDY_GUIDE.md
│   │   ├── STUDY_GUIDE.pdf
│   │   ├── STUDY_GUIDE_DEEP.md
│   │   ├── STUDY_GUIDE_DEEP.pdf
│   │   ├── SUMMARY_2026-12-04.md
│   │   ├── proposal.tex
│   │   ├── proposal_revised.pdf
│   │   ├── proposal_revised.tex
│   │   ├── report.fdb_latexmk
│   │   ├── report.fls
│   │   ├── report.pdf
│   │   ├── report.tex
│   │   ├── report.xdv
│   │   ├── spine.pdf
│   │   └── spine.tex
│   ├── CODING_RULES.md
│   ├── DATASET.md
│   ├── DATA_INTAKE.md
│   ├── EVAL_PROTOCOL.md
│   ├── KNOWLEDGE_TREE.md
│   ├── LEGACY_MODULE_MAP.md
│   ├── REPRODUCE.md
│   ├── THESIS_VS_CODE.md
│   ├── THREAT_MODEL.md
│   └── VPS_DEPLOYMENT_GUIDE.md
├── eval/
│   ├── ci_mini_corpus/
│   │   ├── README.md
│   │   └── sample_policy.md
│   ├── datasets/
│   │   ├── annotations/
│   │   │   ├── GUIDELINES.md
│   │   │   ├── test_annotator1_claude-opus-5.5.jsonl
│   │   │   └── test_annotator2_human.jsonl
│   │   ├── authoring/
│   │   │   └── author_silver.py
│   │   ├── build_dataset.py
│   │   ├── corpus_manifest.json
│   │   ├── dev.jsonl
│   │   ├── injection_cases.jsonl
│   │   ├── queries.jsonl
│   │   ├── queries_author.template.jsonl
│   │   ├── queries_seed.example.jsonl
│   │   ├── queries_silver.jsonl
│   │   ├── rq2_sample20.jsonl
│   │   └── test.jsonl
│   ├── loadtest/
│   │   └── locustfile.py
│   ├── reports/
│   │   └── .gitkeep
│   ├── results/
│   │   └── phase3_2026-11-21/
│   │       ├── scripts/
│   │       │   ├── diag_rewrite.py
│   │       │   ├── dump_candidates.py
│   │       │   ├── probe.py
│   │       │   ├── probe2.py
│   │       │   ├── rerank_dev.sh
│   │       │   ├── rerank_gpu.py
│   │       │   └── sweep_native.sh
│   │       ├── README.md
│   │       ├── abstention_test.json
│   │       ├── bge_sweep_k60_wd0.7.json
│   │       ├── bge_sweep_k60_wd1.0.json
│   │       ├── diag_rewrite_dev.txt
│   │       ├── failure_analysis_dev_hybrid.json
│   │       ├── final_test_rerank.json
│   │       ├── human_answer_ratings.json
│   │       ├── ingest.json
│   │       ├── latency_sequential.json
│   │       ├── load_pipeline_norerank.json
│   │       ├── load_pipeline_rerank.json
│   │       ├── minilm_sweep_k20_wd0.5.json
│   │       ├── minilm_sweep_k20_wd1.0.json
│   │       ├── minilm_sweep_k60_wd0.2.json
│   │       ├── minilm_sweep_k60_wd0.3.json
│   │       ├── minilm_sweep_k60_wd0.5.json
│   │       ├── minilm_sweep_k60_wd1.0.json
│   │       ├── native_dev_k20_wd0.5.json
│   │       ├── native_dev_k20_wd1.0.json
│   │       ├── native_dev_k60_wd0.3.json
│   │       ├── native_dev_k60_wd0.5.json
│   │       ├── native_dev_k60_wd0.7.json
│   │       ├── native_dev_k60_wd1.0.json
│   │       ├── native_resolve_dev.json
│   │       ├── native_resolve_test.json
│   │       ├── native_test_final.json
│   │       ├── rerank_dev_bge-reranker-v2-m3.json
│   │       ├── rerank_dev_mmarco-mMiniLMv2-L12-H384-v1.json
│   │       ├── resolve_gold.json
│   │       ├── retrieval_dev.json
│   │       ├── retrieval_test.json
│   │       ├── review_agreement.json
│   │       ├── rq2_claude_judge.json
│   │       └── tau_calibration_dev.json
│   └── scripts/
│       ├── claim_evidence.py
│       ├── export_results.py
│       ├── load_pipeline.py
│       ├── make_review_sheets.py
│       ├── review_agreement.py
│       ├── rq2_claude_judgments.py
│       └── rq2_daily.sh
├── frontend/
│   ├── e2e/
│   │   ├── helpers/
│   │   │   └── ui-audit.ts
│   │   ├── auth-and-startup.spec.ts
│   │   ├── chat-and-citations.spec.ts
│   │   ├── documents-and-ingest.spec.ts
│   │   ├── ingest-to-rag.live.spec.ts
│   │   ├── members-and-admin.spec.ts
│   │   ├── rbac-route-guards.spec.ts
│   │   ├── resilience-and-ux.spec.ts
│   │   └── shell-theme-i18n.spec.ts
│   ├── public/
│   │   ├── vendor/
│   │   │   └── pdfjs/
│   │   │       └── pdf.worker.min.mjs
│   │   ├── logo-icon.svg
│   │   └── logo.svg
│   ├── src/
│   │   ├── app/
│   │   │   ├── admin/
│   │   │   │   └── page.tsx
│   │   │   ├── chat/
│   │   │   │   └── page.tsx
│   │   │   ├── documents/
│   │   │   │   └── page.tsx
│   │   │   ├── ingest/
│   │   │   │   └── page.tsx
│   │   │   ├── login/
│   │   │   │   └── page.tsx
│   │   │   ├── members/
│   │   │   │   └── page.tsx
│   │   │   ├── playground/
│   │   │   │   └── page.tsx
│   │   │   ├── settings/
│   │   │   │   └── page.tsx
│   │   │   ├── error.tsx
│   │   │   ├── favicon.ico
│   │   │   ├── layout.tsx
│   │   │   ├── not-found.tsx
│   │   │   └── page.tsx
│   │   ├── hooks/
│   │   │   ├── useChatQuery.ts
│   │   │   ├── useConversations.ts
│   │   │   └── useProjects.ts
│   │   ├── i18n/
│   │   │   └── i18n.ts
│   │   ├── lib/
│   │   │   └── theme/
│   │   │       ├── AntdProvider.tsx
│   │   │       ├── ThemeProvider.tsx
│   │   │       └── tokens.ts
│   │   ├── modules/
│   │   │   ├── auth/
│   │   │   │   ├── api/
│   │   │   │   │   └── authApi.ts
│   │   │   │   ├── store/
│   │   │   │   │   └── authSlice.ts
│   │   │   │   └── types.ts
│   │   │   ├── chat/
│   │   │   │   ├── api/
│   │   │   │   │   └── queryApi.ts
│   │   │   │   ├── components/
│   │   │   │   │   ├── AbstentionNotice.tsx
│   │   │   │   │   ├── ConfidenceBadge.tsx
│   │   │   │   │   ├── ExportButton.tsx
│   │   │   │   │   ├── FeedbackControls.tsx
│   │   │   │   │   ├── MessageActions.tsx
│   │   │   │   │   ├── QueryInput.tsx
│   │   │   │   │   └── TabularSnippetViewer.tsx
│   │   │   │   └── hooks/
│   │   │   │       └── useChatQuery.ts
│   │   │   ├── citations/
│   │   │   │   ├── components/
│   │   │   │   │   ├── CitationBadges.tsx
│   │   │   │   │   ├── CitationCard.tsx
│   │   │   │   │   ├── CitationMarker.tsx
│   │   │   │   │   ├── CitationPanel.tsx
│   │   │   │   │   ├── CitationPreviewModal.tsx
│   │   │   │   │   ├── ExportBundleModal.tsx
│   │   │   │   │   ├── PdfPreview.tsx
│   │   │   │   │   ├── SheetPreview.tsx
│   │   │   │   │   ├── SnippetMarkdown.tsx
│   │   │   │   │   └── SnippetTable.tsx
│   │   │   │   ├── hooks/
│   │   │   │   │   └── useSourceFileActions.ts
│   │   │   │   ├── highlight.ts
│   │   │   │   ├── markers.ts
│   │   │   │   ├── normalizeCitation.ts
│   │   │   │   └── registry.ts
│   │   │   ├── conversations/
│   │   │   │   ├── api/
│   │   │   │   │   └── conversationApi.ts
│   │   │   │   ├── components/
│   │   │   │   │   ├── ConversationHistory.tsx
│   │   │   │   │   └── ConversationListItem.tsx
│   │   │   │   ├── hooks/
│   │   │   │   │   └── useConversations.ts
│   │   │   │   └── store/
│   │   │   │       └── conversationSlice.ts
│   │   │   ├── ingest/
│   │   │   │   ├── api/
│   │   │   │   │   └── ingestApi.ts
│   │   │   │   └── components/
│   │   │   │       ├── AccessTagBadge.tsx
│   │   │   │       ├── DocumentUploadForm.tsx
│   │   │   │       └── JobStatusBadge.tsx
│   │   │   ├── members/
│   │   │   │   └── api/
│   │   │   │       └── membersApi.ts
│   │   │   ├── notifications/
│   │   │   │   ├── api/
│   │   │   │   │   └── notificationsApi.ts
│   │   │   │   └── components/
│   │   │   │       └── NotificationPopover.tsx
│   │   │   ├── openproject/
│   │   │   │   ├── api/
│   │   │   │   │   └── openprojectApi.ts
│   │   │   │   ├── components/
│   │   │   │   │   └── OpenProjectSyncCard.tsx
│   │   │   │   └── hooks/
│   │   │   │       └── useOpenProjectSync.ts
│   │   │   ├── projects/
│   │   │   │   ├── api/
│   │   │   │   │   ├── documentApi.ts
│   │   │   │   │   ├── pipelineConfigApi.ts
│   │   │   │   │   └── projectApi.ts
│   │   │   │   ├── components/
│   │   │   │   │   ├── DocumentHistoryList.tsx
│   │   │   │   │   ├── DocumentVersionList.tsx
│   │   │   │   │   ├── PipelineConfigCard.tsx
│   │   │   │   │   ├── ProjectDropdown.tsx
│   │   │   │   │   ├── ProjectModal.tsx
│   │   │   │   │   └── ProjectSelector.tsx
│   │   │   │   ├── hooks/
│   │   │   │   │   ├── useProjectRole.ts
│   │   │   │   │   └── useProjects.ts
│   │   │   │   └── store/
│   │   │   │       └── projectSlice.ts
│   │   │   └── shared/
│   │   │       ├── api/
│   │   │       │   ├── client.ts
│   │   │       │   ├── config.ts
│   │   │       │   └── mockHandler.ts
│   │   │       ├── auth/
│   │   │       │   ├── PermissionContext.tsx
│   │   │       │   └── permissions.ts
│   │   │       ├── components/
│   │   │       │   ├── ui/
│   │   │       │   │   ├── Avatar.tsx
│   │   │       │   │   ├── Badge.tsx
│   │   │       │   │   ├── Button.tsx
│   │   │       │   │   ├── Card.tsx
│   │   │       │   │   ├── Divider.tsx
│   │   │       │   │   ├── Select.tsx
│   │   │       │   │   ├── Skeleton.tsx
│   │   │       │   │   ├── Textarea.tsx
│   │   │       │   │   └── Tooltip.tsx
│   │   │       │   ├── AppLoadingScreen.tsx
│   │   │       │   ├── AppShell.tsx
│   │   │       │   ├── Breadcrumb.tsx
│   │   │       │   ├── Can.tsx
│   │   │       │   ├── PageAccessGuard.tsx
│   │   │       │   ├── Sidebar.tsx
│   │   │       │   ├── ThemeToggle.tsx
│   │   │       │   └── TopBar.tsx
│   │   │       ├── i18n/
│   │   │       │   ├── locales/
│   │   │       │   │   ├── en.json
│   │   │       │   │   └── vi.json
│   │   │       │   └── i18n.ts
│   │   │       ├── store/
│   │   │       │   ├── store.ts
│   │   │       │   └── uiSlice.ts
│   │   │       ├── theme/
│   │   │       │   ├── AntdProvider.tsx
│   │   │       │   ├── ThemeProvider.tsx
│   │   │       │   └── tokens.ts
│   │   │       └── types/
│   │   │           └── api.ts
│   │   ├── store/
│   │   │   ├── conversationSlice.ts
│   │   │   ├── projectSlice.ts
│   │   │   ├── store.ts
│   │   │   └── uiSlice.ts
│   │   ├── styles/
│   │   │   ├── globals.css
│   │   │   └── tokens.css
│   │   └── types/
│   │       └── markdown.d.ts
│   ├── .env.example
│   ├── AGENTS.md
│   ├── CLAUDE.md
│   ├── eslint.config.mjs
│   ├── next-env.d.ts
│   ├── next.config.mjs
│   ├── package-lock.json
│   ├── package.json
│   ├── playwright.config.ts
│   ├── playwright.live.config.ts
│   ├── postcss.config.mjs
│   ├── tailwind.config.ts
│   └── tsconfig.json
├── infra/
│   ├── ci/
│   │   ├── README.md
│   │   └── thesis-eval.yml
│   ├── docker/
│   │   ├── upstreams/
│   │   │   ├── backend.conf
│   │   │   └── frontend.conf
│   │   ├── backend.Dockerfile
│   │   ├── frontend.Dockerfile
│   │   └── nginx.conf
│   ├── scripts/
│   │   ├── deploy.sh
│   │   ├── setup-vps.sh
│   │   └── setup-wireguard.sh
│   ├── docker-compose.prod.yml
│   └── docker-compose.yml
├── scripts/
│   ├── gen_knowledge_tree.py
│   ├── reindex_from_minio.py
│   └── verify-all.sh
├── services/
│   └── openproject_sync/
│       ├── Dockerfile
│       ├── README.md
│       ├── docker-compose.standalone.yml
│       ├── formatter.py
│       ├── main.py
│       ├── openproject_client.py
│       ├── pyproject.toml
│       ├── requirements.txt
│       └── schemas.py
├── test-results/
│   ├── frontend-e2e-auth-and-star-366c1-le-and-blocks-Open-Redirect/
│   │   └── error-context.md
│   ├── frontend-e2e-auth-and-star-69b60-and-loads-Dashboard-cleanly/
│   │   └── error-context.md
│   ├── frontend-e2e-chat-and-cita-48a7e-indices-into-citation-pills/
│   │   └── error-context.md
│   ├── frontend-e2e-chat-and-cita-76e85--playground-to-chat-cleanly/
│   │   └── error-context.md
│   ├── frontend-e2e-chat-and-cita-caa44-s-cache-hit-badge-on-repeat/
│   │   └── error-context.md
│   ├── frontend-e2e-documents-and-61e81-ow-s-exact-document-version/
│   │   └── error-context.md
│   ├── frontend-e2e-documents-and-82a35-nly-to-documents-tab-upload/
│   │   └── error-context.md
│   ├── frontend-e2e-ingest-to-rag-75922-plicates-SHA-256-re-uploads/
│   │   └── error-context.md
│   ├── frontend-e2e-members-and-a-4877d-tab-without-fabricated-rows/
│   │   └── error-context.md
│   ├── frontend-e2e-members-and-a-927cf--mobile-overflow-at-390x844/
│   │   └── error-context.md
│   ├── frontend-e2e-rbac-route-gu-08f10-d-admin-via-PageAccessGuard/
│   │   └── error-context.md
│   ├── frontend-e2e-rbac-route-gu-13f78-cuments-and-chat-accessible/
│   │   └── error-context.md
│   ├── frontend-e2e-resilience-an-180f4-lure-and-recovers-via-retry/
│   │   └── error-context.md
│   ├── frontend-e2e-resilience-an-4ab25--on-documents-upload-studio/
│   │   └── error-context.md
│   ├── frontend-e2e-resilience-an-52cbd--Light-theme-and-VI-EN-i18n/
│   │   └── error-context.md
│   ├── frontend-e2e-resilience-an-ff725-hout-locking-the-chat-input/
│   │   └── error-context.md
│   ├── frontend-e2e-shell-theme-i-c3187-t-Antd-deprecation-warnings/
│   │   └── error-context.md
│   └── .last-run.json
├── .dockerignore
├── .env.example
├── .env.production.example
├── .gitignore
├── AGENTS.md
├── GEMINI.md
├── README.md
├── README.vi.md
└── docker-compose.yml
```
<!-- TREE:END -->
