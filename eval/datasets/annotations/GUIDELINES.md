# Annotation guidelines: silver test-set audit

Purpose: check the LLM-drafted silver labels of `eval/datasets/test.jsonl` (77 questions)
before they are used as gold. Annotators work independently and label every row.

Two independent auditors labelled the rows with these guidelines (the human left two U labels blank): one human annotator
(`test_annotator2_human.jsonl`) and an LLM, Claude Opus 5.5 (`test_annotator1_claude-opus-5.5.jsonl`).
Agreement between them is in `eval/results/phase3_2026-11-21/review_agreement.json`.

## Labels

For **answerable** rows (`answerable: true`), read the question (and its `history` for
multi-turn rows), the reference answer (`ground_truth`) and the evidence fragments
(`gold_evidence`):

- **L1, evidence answers the question.** 1 if the evidence fragments contain the information
  needed to answer the question. For list or aggregate questions, the evidence must contain the
  whole list, not only part of it. 0 otherwise.
- **L2, reference answer fully supported.** 1 if every claim in the reference answer is stated
  in the evidence fragments. Translations or glosses of a Japanese label count as supported;
  added details (a framework name, an extra step, a meaning of a field) do not. 0 otherwise.

For **unanswerable** rows (`answerable: false`):

- **U, valid unanswerable.** 1 if the question is clear and the corpus does not contain its
  answer. 0 if the corpus answers it, fully or in part. Annotators may search the corpus text.

Give a one-line reason for every 0.

## Files

- `test_annotator1_claude-opus-5.5.jsonl`: annotator 1 (LLM).
- `test_annotator2_human.jsonl`: annotator 2 (human); labels and short notes only.
- Agreement: `eval/scripts/review_agreement.py` -> `eval/results/phase3_2026-11-21/review_agreement.json`.
