# Code layout after the hardening pass

`ragapp/modules/*` is canonical. Static import analysis (main, tests, alembic, scripts, eval,
testing as roots) found these legacy modules unreachable and they were removed:
`api/routes/{conversations,documents,export,feedback,ingest,projects,query}.py`,
`api/schemas/{conversation,document,ingest,project}.py`, `generation/{citation_mapper,prompt_builder}.py`,
`generation/llm_providers/`, `ingestion/`, `orchestration/query_pipeline.py`, `retrieval/`,
`persistence/repositories/{conversation,document,document_version,project,chunk}_repo.py`.
(Recoverable from tag `pre-audit`.)

Still present on purpose: `persistence/` (thin re-export layer + feedback repo), `reranking/`,
`rewriting/`, `embedding/` (not yet moved under `modules/`), `generation/service.py` and
`generation/guardrail.py` (shim) , and unimplemented stubs `reranking/colbert_reranker.py`,
`modules/ingestion/chunking/hierarchical_semantic.py`.

Remaining cleanup: move `reranking/`, `rewriting/`, `embedding/`, `generation/service.py` under
`modules/`; remove `feedback/service.py`, `export/service.py` if confirmed unused; delete
`services/openproject_sync` vs `modules/openproject_sync` duplicate after choosing one.
