# Evaluation data and results

Everything behind the evaluation chapter of the thesis (`docs/thesis/report.tex`).
Repository: <https://github.com/duong-hong-quan/rag-system>

| What | Folder | Link |
|---|---|---|
| Held-out test set (68 author-written questions, gold labels), injection cases, corpus manifest | `eval/datasets/` | <https://github.com/duong-hong-quan/rag-system/tree/main/eval/datasets> |
| Main results: held-out run of 2026-12-06 (metrics only) | `eval/results/author_test_2026-12-06/` | <https://github.com/duong-hong-quan/rag-system/tree/main/eval/results/author_test_2026-12-06> |
| Development-phase results (silver set, sweeps, load tests) | `eval/results/phase3_2026-11-21/` | <https://github.com/duong-hong-quan/rag-system/tree/main/eval/results/phase3_2026-11-21> |
| Evaluation, export and rating scripts | `eval/scripts/` | <https://github.com/duong-hong-quan/rag-system/tree/main/eval/scripts> |
| Evaluation harness (retrieval arms, abstention, RAGAs, injection) | `backend/src/ragapp/evaluation/` | <https://github.com/duong-hong-quan/rag-system/tree/main/backend/src/ragapp/evaluation> |
| Load-test client | `eval/loadtest/` | <https://github.com/duong-hong-quan/rag-system/tree/main/eval/loadtest> |

## Datasets (`eval/datasets/`)

| File | Rows | Use in the thesis |
|---|---|---|
| `test_author.jsonl` | 68 (52 answerable, 16 unanswerable) | Held-out test set, main results (Chapter 4) |
| `test_author_resolved.jsonl` | 68 | Same set with `relevant_passage_ids` resolved to chunk ids |
| `injection_cases.jsonl` | 12 | Indirect prompt-injection test (Section 5.3) |
| `corpus_manifest.json` | 5 files | Corpus listing with file hashes; the documents themselves are not published |
| `queries_silver.jsonl`, `dev.jsonl`, `test.jsonl` | 194 / 117 / 77 | Silver development set used for tuning only |
| `annotations/` | | Label audits of the silver test split |

Dataset card: [`docs/DATASET.md`](../docs/DATASET.md). Protocol: [`docs/EVAL_PROTOCOL.md`](../docs/EVAL_PROTOCOL.md).
Reproduction: [`docs/REPRODUCE.md`](../docs/REPRODUCE.md).

Raw run outputs (`eval/reports/`) are git-ignored because they contain passage text from
the confidential corpus and generated answers; only metrics-only exports are committed.
