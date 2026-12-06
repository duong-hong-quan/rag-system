# Proposal addendum: revised success criteria

**Student:** Duong Hong Quan, MSA23236
**Supervisor:** Huynh Cong Viet Ngu, PhD.
**Proposal:** dated 15 August 2026
**Request date:** 4 December 2026
**Status:** approved by the supervisor, as confirmed by the student on 4 December 2026. Keep the signed copy or e-mail with this file.

This revision was requested **after** the evaluation results were known. The thesis states that, keeps the original criteria visible, and reports every measured result, including those for criteria that are removed.

## Proposed changes

| # | Original criterion | Proposed | Result measured | Reason |
|---|---|---|---|---|
| 1 | O2: at least +10 points of Recall@5 over BM25 | Remove; report the comparison as a finding | +1.8 points (0.866 vs 0.848, p = 0.81) | The Okapi BM25 baseline is much stronger than assumed (0.848), which leaves little room above it |
| 2 | O4: end-to-end P95 ≤ 6 s | Remove the threshold; keep the obligation to measure and explain latency | 44.3 s with re-ranking, about 8.8 s without (CPU) | No GPU is available; re-ranking takes about 22.8 s on CPU, and a hosted model adds several seconds |
| 3 | O5: at least five independent reviewers, Cohen's κ ≥ 0.60 | One independent reviewer, at least 50 answers, at least 85% acceptable; remove κ | 19 answers, 94.7% acceptable; 31 more to be rated | Reviewers with domain knowledge and access to the confidential documents could not be recruited. κ cannot be computed with one reviewer |
| 4 | Two annotators and a third to resolve disagreements | One human annotator and an LLM auditor, no adjudication | 194 questions; human–LLM κ 0.57 (L1), 0.76 (L2) | Same reason |

## Consequences the supervisor should weigh

- Without change 1 there is no evidence that hybrid retrieval finds more relevant passages than BM25. The thesis would still say so.
- With one reviewer, who works at the company that wrote the specification, the human evaluation cannot show agreement between people.
- The criteria not covered by this request stay as proposed, including answer relevancy ≥ 0.85 (measured 0.820) and context precision ≥ 0.80 (measured 0.794).

## Decision

| Change | Approved | Not approved | Comment |
|---|---|---|---|
| 1 | ☐ | ☐ | |
| 2 | ☐ | ☐ | |
| 3 | ☐ | ☐ | |
| 4 | ☐ | ☐ | |

Supervisor signature and date: ______________________
