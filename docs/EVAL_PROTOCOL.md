# Evaluation protocol

Targets (from code docstrings; confirm against `proposal.tex`): Recall@5 >= 0.85, MRR >= 0.75,
>= +10 pp over lexical baseline, RAGAS faithfulness >= 0.90 / answer relevancy >= 0.85 /
context precision >= 0.80, P95 <= 6 s, Cohen's kappa >= 0.6, >= 5 reviewers x >= 50 answers,
acceptable-or-better >= 85 %.

## 0. Run reported in the thesis (held-out set, 6 December 2026)
The results of the thesis come from one run on the author-written held-out set, not from the
silver dev/test split described below (that split was used for development and tuning only).

- Dataset: `eval/datasets/test_author_resolved.jsonl` (68 rows: 52 answerable, 16 unanswerable;
  labels committed in `364b369` before any run). Description: `docs/DATASET.md`.
- Settings: `RAGAPP_PIPELINE_FIXED_K=true`, `RAGAPP_AGGREGATE_BOOST_ENABLED=false`,
  `RAGAPP_GEMINI_FALLBACK=false`, `RAGAPP_FOLLOWUP_CONTEXT=true`, `RAGAPP_RERANKER=cross_encoder`,
  generator `gemini-3-flash-preview`, guardrail tau = 0.51 (fixed before the run).
- Retrieval arms and answers come from `ragapp.evaluation.run_experiments` (run metadata in
  `summary.json`: k = 5, seed = 13), for example:
  `python -m ragapp.evaluation.run_experiments --dataset ../eval/datasets/test_author_resolved.jsonl --k 5 --seed 13 --rerank --out ../eval/reports/author_test/retrieval.json --answers-out ../eval/reports/author_test/answers.jsonl --ablations full_pipeline`
- Faithfulness, answer relevancy and context precision were scored by Claude Opus as the judge
  (four independent instances); human grading of all 68 answers by one rater.
- Abstention sweep and latency profile: `python eval/scripts/heldout_metrics.py eval/reports/author_test/answers.jsonl eval/results/author_test_2026-12-06`.
- Metrics-only results, mapped to each table of the report:
  [`eval/results/author_test_2026-12-06/README.md`](../eval/results/author_test_2026-12-06/README.md).

## 1. Dataset (`eval/datasets/`)
- Target size: 150-200 queries. Mix: point lookup, aggregate/list, date-specific, multi-turn,
  **>= 20 % unanswerable** (needed for abstention), >= 20 prompt-injection cases.
- Sources: LLM-generated from documents (reviewed by hand), sampled real queries, hand-written.
- Pipeline: `ragapp.evaluation.dataset_builder generate-candidates` (pool from >= 2 retrievers)
  -> two annotators judge independently -> `eval/datasets/build_dataset.py merge` (kappa +
  disagreements) -> adjudicate -> split.
- Split dev / test (e.g. 60/40). **Tune tau, k, weights on dev only; run test once at the end.**
- Add `answerable` (bool) and `ground_truth` (string) to each row for abstention and RAGAS.
- Corpus is internal company data: anonymise, record permission to use, state it in the thesis.

## 2. Experiments (all one command, seeded, cache disabled, `fixed_k`)
| Question | Command |
|---|---|
| Retrieval vs lexical baseline (RQ1) | `python -m ragapp.evaluation.run_experiments --dataset ../eval/datasets/queries.jsonl --k 5 --rerank --out ../eval/reports/retrieval.json` |
| Ablations (RQ3) | `... --answers-out ../eval/reports/answers.jsonl --ablations full_pipeline no_rerank no_rewrite llm_rewrite bm25_only dense_only naive_rag` |
| Faithfulness etc. (RQ2) | `python -m ragapp.evaluation.ragas_run --answers ../eval/reports/answers.jsonl --out ../eval/reports/ragas.json` |
| Blind human eval | `python -m ragapp.evaluation.human_eval.sampler make ...` then `summarize ...` |
| Abstention / tau | `ragapp.evaluation.abstention.sweep_tau` over (confidence, answerable) pairs |
| Latency | `locust -f eval/loadtest/locustfile.py ...` (warm and cold cache) |
| Citation localisation | `python -m ragapp.evaluation.citation_eval ...` |

Every comparison reports a bootstrap CI; system-vs-baseline uses a paired bootstrap.
Set `RAGAPP_PIPELINE_FIXED_K=true` and `RAGAPP_AGGREGATE_BOOST_ENABLED=false` for eval runs
of the deployed pipeline.

## 3. Tooling map
| Need | Tool |
|---|---|
| Draft silver dataset from corpus | `ragapp.evaluation.synthesize_queries` (then 2-annotator review) |
| True BM25 / Vietnamese-segmented BM25 | `FullCorpusBM25Retriever`, `--segment-vi` (needs `pyvi` or `underthesea`) |
| Citation verification metric | `--verify lexical|llm` on `run_experiments --answers-out` (unsupported / uncited / precision) |
| Abstention calibration | `python -m ragapp.evaluation.abstention --answers ...` (needs `answerable=false` rows) |
| Prompt injection | `ragapp.evaluation.injection_eval` + `eval/datasets/injection_cases.jsonl` |

## 4. Still requires people or a live environment
Status after the thesis run: the held-out set, one human rater and the load tests are done (section 0);
the items below that remain open are a second rater, five reviewers and a dependency lock file.

Gold labels and annotators, >= 5 human reviewers, running every experiment on the real corpus,
embedding/reranker model comparison runs (`RAGAPP_EMBEDDING_MODEL_NAME`, `RAGAPP_CROSS_ENCODER_MODEL`,
then reindex), load test numbers, choosing tau from the sweep, dependency lock file.

See also docs/DATA_INTAKE.md for the data hand-off checklist and `ragapp.evaluation.dataset_tools` (validate/split/anonymize/attach-meta).
