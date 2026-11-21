# Reproducing the results

1. Python >= 3.11, Postgres 16 + pgvector, MinIO (see `docker-compose.yml`).
2. `cd backend && pip install -e ".[dev,eval]"`; copy `.env.example` -> `.env`; set an LLM key.
3. `alembic upgrade head`; ingest the corpus (`POST /ingest` or `scripts/reindex_from_minio.py`).
4. Eval settings: `RAGAPP_PIPELINE_FIXED_K=true`, `RAGAPP_AGGREGATE_BOOST_ENABLED=false`,
   `RAGAPP_RERANKER=cross_encoder` (for the rerank arms).
5. Run the commands in `docs/EVAL_PROTOCOL.md` section 2. Reports go to `eval/reports/` with the
   git hash in `meta`. Tag the commit used for the thesis (`git tag thesis-final`).
6. Production: `RAGAPP_ENV=production` requires `RAGAPP_AUTH_JWT_SECRET` (>= 32 chars).
