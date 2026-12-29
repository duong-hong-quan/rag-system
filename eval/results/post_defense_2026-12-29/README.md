# Post-defence supplementary analyses (2026-12-29)

Metrics only. Made after the defence in answer to the committee's comments, on the held-out set that
had already been scored; no setting was chosen from them.

- `injection.json`: prompt-injection cases (`eval/scripts/injection_extended.py`).
- `offline.json`: 10 against 20 re-ranking candidates, the lexical citation verifier and the corrected
  guardrail, computed from the recorded run of 2026-12-06.
- `answer_ablation.json`: correctness by configuration on all 52 answerable and 16 unanswerable questions
  (`eval/scripts/answer_ablation.py`, `answer_ablation_judge.py blind-export`, `answer_ablation_summary.py`).
  Correctness, faithfulness and useful passages judged blind by Claude (`faith-export` for the last two;
  not computed for the whole-corpus prompt).
- `load_corrected.json`: end-to-end load with the real LLM, and the November stub-LLM load test with
  cache hits removed (the old script repeated questions between levels; since fixed).
