# Phase 3 results (2026-11-21)

> **Development-phase results.** The thesis now reports the author-written held-out set: see
> [`../author_test_2026-12-06/README.md`](../author_test_2026-12-06/README.md). Of this folder, the report still
> uses only the concurrent load test (Table 5.3: `load_pipeline_norerank.json`, `load_pipeline_rerank.json`).
> In both files the second level repeated questions of the first and got them from the cache; the report uses the
> corrected figures in [`../post_defense_2026-12-29/load_corrected.json`](../post_defense_2026-12-29/load_corrected.json).
> The table numbers below refer to an earlier version of the report.

Metrics-only copies of the development-phase evaluation runs (silver set).
They contain no corpus text: raw reports (with evidence fragments and chunk text) stay in the
git-ignored `eval/reports/phase3_2026-11-21/` and are converted with
`python eval/scripts/export_results.py <raw dir> <this dir>`.

## Where each reported number comes from

| Report location | File(s) |
|---|---|
| Table 5.2 (test split, all arms) | `final_test_rerank.json` |
| Table 5.3 row 1 (original configuration, dev) | `retrieval_dev.json` |
| Table 5.3 rows 2–3 (Okapi BM25 in fusion, dense-weight sweep, MiniLM) | `minilm_sweep_k60_wd*.json`, `minilm_sweep_k20_wd*.json` |
| Table 5.3 row 4 (bge-m3, xlsx via PDF) | `bge_sweep_k60_wd1.0.json`, `bge_sweep_k60_wd0.7.json` |
| Table 5.3 row 5, fusion-constant selection (native xlsx) | `native_dev_k*_wd*.json` (best: k=20, w_dense=0.5) |
| Table 5.3 row 6, Table 5.6 (cross-encoders, dev) | `rerank_dev_bge-reranker-v2-m3.json`, `rerank_dev_mmarco-mMiniLMv2-L12-H384-v1.json` |
| ms-marco cross-encoder on the original configuration | `retrieval_dev.json`, `retrieval_test.json` (arm `hybrid_rerank`) |
| Test run of the hybrid arm before re-ranking was added | `native_test_final.json` (identical hybrid numbers to `final_test_rerank.json`) |
| Rewriter effect on BM25 vs dense (§5.4, Ch. 7) | `diag_rewrite_dev.txt` |
| Encoder comparison, 66 % truncation, median word pieces | `probe_baisclok6.log` (DB chunks), `probe_bbb7knzlz.log` (native chunks) |
| Failure analysis (Ch. 6) | `failure_analysis_dev_hybrid.json` |
| Gold resolution counts (87 dev / 56 test, unresolved sources) | `native_resolve_dev.json`, `native_resolve_test.json`; PDF-mode: `resolve_gold.json` |
| Ingested files and access tags | `ingest.json` |
| Guardrail threshold selection, dev (Table 5.4) | `tau_calibration_dev.json` |
| Abstention on test with the selected threshold (Table 5.4) | `abstention_test.json` |
| Per-stage latency, sequential (Table 5.7) | `latency_sequential.json` (from stage timings of the Gemini test answers; generation from the 19 answers before the quota was hit) |
| Concurrent load on the pipeline, stub generator (Table 5.8) | `load_pipeline_norerank.json`, `load_pipeline_rerank.json` (`eval/scripts/load_pipeline.py`) |
| RQ2 faithfulness / answer relevancy, LLM judge Claude Opus 5.5 (Table 5.5) | `rq2_claude_judge.json` (verdicts and generated questions in `eval/scripts/rq2_claude_judgments.py`; evidence aid `eval/scripts/claim_evidence.py`) |
| Optional Gemini-judge run on the seeded 20-question sample | `rq2_ragas_sample20.json`, `rq2_per_sample.json` (written by `eval/scripts/rq2_daily.sh`, not used in the report) |
| Label audit of the 77 test questions, human annotator vs LLM (Table 5.1) | `review_agreement.json` (`label_audit`); LLM labels in `eval/datasets/annotations/`; the human workbook contains corpus text and stays in the git-ignored `eval/reports/phase3_2026-11-21/human_review/` |
| Human rating of the 19 answers (Table 5.9) | `review_agreement.json` (`answer_rating`, `eval/scripts/review_agreement.py`) |

`INVALID_minilm_sweep_k20_wd0.3.json` was dropped: it ran while migration 0018 had set all
embeddings to NULL (dense recall 0.000).

## Observations recorded here because they cannot be re-run

- **IVFFlat index (before migration 0018).** With `lists = 100` built on a 97-row table and the
  default `ivfflat.probes = 1`, forcing the index (`SET enable_seqscan = off`) and asking for the
  50 nearest neighbours of a stored embedding returned **1** row. The planner used a sequential scan
  for the small table, so the evaluation itself was not affected, but a larger corpus would have
  been. Migration 0018 replaced the index with HNSW.
- **GPU attempt.** `scripts/rerank_gpu.py` on the host's Metal (MPS) device aborted with
  `MPSKernel MTLComputePipelineStateCache unable to load function scan_add` (third-party NVIDIA
  Metal driver). No GPU numbers exist.

## Environment

Intel Core i5-12400F (6 cores / 12 threads), 32 GB RAM, no usable GPU. Backend in Docker
(12 CPUs, 8 GB): Python 3.11.18, PyTorch 2.15.0+cpu, sentence-transformers 6.3.0,
rank_bm25 0.2.2, SQLAlchemy 2.1.9, PostgreSQL 16.16, pgvector 0.8.7.
Evaluation flags: `RAGAPP_PIPELINE_FIXED_K=true`, `RAGAPP_AGGREGATE_BOOST_ENABLED=false`.
Bootstrap: 1,000 resamples, seed 13. Dev/test split: 60/40 stratified, seed 42.

## RQ2 on the Gemini free tier

The free tier allows 20 requests per day per model, so RQ2 runs on a fixed sample
(`eval/datasets/rq2_sample20.jsonl`, seed 13) over several days: run
`eval/scripts/rq2_daily.sh` once a day until it reports `20/20 answered, 20 scored`.
Generator `gemini-3-flash-preview` (fallback disabled), judge `gemini-3.5-flash`,
metrics faithfulness and answer relevancy. Answers and per-sample scores with text stay
in `eval/reports/phase3_2026-11-21/rq2/` (git-ignored).

## Scripts

`scripts/` holds the one-off scripts used for these runs (encoder probes, sweeps, candidate
dump, re-ranking on GPU, rewriter diagnosis). They read the corpus from a local path and are
kept for reproducibility; the supported entry points are `ragapp.evaluation.run_experiments`
and `ragapp.evaluation.resolve_gold`.
