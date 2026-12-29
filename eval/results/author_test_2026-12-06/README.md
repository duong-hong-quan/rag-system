# Held-out results (author-written set, run of 2026-12-06)

Metrics-only copies of the held-out evaluation behind Chapter 4 and Section 5.5 of
`docs/thesis/report.tex`. They hold no corpus text and no generated answers: the raw
outputs (`answers.jsonl`, `retrieval.json`) stay in the git-ignored `eval/reports/author_test/`.

- Questions and gold labels: [`eval/datasets/test_author.jsonl`](../../datasets/test_author.jsonl)
  (68 rows: 52 answerable, 16 unanswerable), resolved to chunk ids in
  [`eval/datasets/test_author_resolved.jsonl`](../../datasets/test_author_resolved.jsonl).
  The labels were committed before any system run.
- Generator `gemini-3-flash-preview`; re-ranker `BAAI/bge-reranker-v2-m3`; encoder `BAAI/bge-m3`;
  RRF k = 20, dense weight 0.5; guardrail threshold tau = 0.51.

## Where each reported number comes from

| Report location | File | Key(s) |
|---|---|---|
| Table 4.2, retrieval arms (Recall@5, MRR, CI, paired difference vs BM25) | `summary.json` | `retrieval`, `retrieval_meta`; the selected pipeline, arm (5), is `hybrid_rerank_rawq` (cross-encoder scores the user's question), and arm (6) is `hybrid_rerank` (it scores the rewritten one) |
| Table 4.3, faithfulness / answer relevancy / context precision (judge Claude Opus) | `ragas_judge.json` | `faithfulness`, `answer_relevancy`, `context_precision`, `by_type`, `per_answer` |
| Table 4.4, effect of query rewriting | `gold_sens.json` | `bm25_raw`, `bm25_rw`, `dense_raw`, `dense_rw`, `rerank_rewrittenq`, `norewrite_rerank_rawq` |
| Table 4.5, BM25 with and without the re-ranker vs the pipeline | `gold_bm25rr.json` | `metrics`, `delta_recall`, `delta_mrr` |
| Table 4.6, fusion-constant sensitivity | `gold_sens.json` | `hybrid_grid_norerank`, `hybrid_grid_rerank_rawq` |
| Table 4.7, dense encoders (MiniLM vs bge-m3) | `gold_sens.json` | `minilm_raw`, `minilm_rw`, `minilm_truncated_share`, `dense_raw` |
| Table 4.8, abstention as a function of tau | `abstention_sweep.json` | `sweep`, `median_confidence` |
| Section 4.3, abstention at the deployed tau | `summary.json` | `abstention` |
| Table 4.9, naive single-stage baseline | `gold_sens2.json` | `naive_dense_raw`, `hybrid_norerank`, `full_pipeline` |
| Table 4.11, rater's grading of the 68 answers; Table A.2, error analysis | `summary.json` | `human_grading`, `answer_correctness_llm_judge` |
| Table 5.2, per-stage latency (sequential, laptop GPU) | `latency_profile.json` | `stages_answered`, `end_to_end_*` |

Table 5.3 (concurrent load, CPU-only desktop) comes from
[`eval/results/phase3_2026-11-21/load_pipeline_*.json`](../phase3_2026-11-21/), produced by
[`eval/scripts/load_pipeline.py`](../../scripts/load_pipeline.py).
The prompt-injection test of Section 5.3 uses
[`eval/datasets/injection_cases.jsonl`](../../datasets/injection_cases.jsonl) and
`python -m ragapp.evaluation.injection_eval`.

## Regenerating

```bash
# retrieval arms and generation on the held-out set (see docs/EVAL_PROTOCOL.md)
cd backend && ./.venv/bin/python -m ragapp.evaluation.run_experiments --help

# abstention sweep and latency profile from the raw answers file
python eval/scripts/heldout_metrics.py eval/reports/author_test/answers.jsonl \
    eval/results/author_test_2026-12-06
```
