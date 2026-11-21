# Threat model and data-handling notes

## Data flow
Documents -> parsers -> chunks -> **local** SBERT embeddings (no third-party API) -> Postgres/pgvector.
At query time the top passages and the question are sent to the **configured LLM provider**
(Anthropic / OpenAI / Gemini) for rewriting (if `RAGAPP_REWRITER=llm`), generation, and optional
LLM citation verification. So embeddings stay local, but *retrieved plaintext leaves the deployment*
whenever a hosted provider is used. For confidential corpora use a self-hosted OpenAI-compatible
endpoint behind the same `LLMProvider` interface and report that configuration separately.

## Threats and controls
| ID | Threat | Control in code | Evidence / gap |
|---|---|---|---|
| T1 | Cross-tenant / over-permissive retrieval | `AccessFilter` (access tag + `project_id`) applied inside the SQL before scoring, in both lexical and dense paths; query cache keyed per tenant with epoch invalidation | unit tests (`test_access_filter`, cache tests); no adversarial leakage test yet |
| T2 | Indirect prompt injection via documents | Prompt rule 7 marks sources untrusted; `injection_eval.py` + 12 cases measure attack-success rate | run `python -m ragapp.evaluation.injection_eval` per model and report the rate |
| T3 | Hallucinated or unsupported citations | Confidence guardrail (abstain), marker mapper, `citation_verify` (lexical/LLM) with `flag`/`strip` | calibrate tau (`abstention.py`); measure unsupported-claim rate |
| T4 | Weak secrets / misconfiguration | Production refuses default or short `RAGAPP_AUTH_JWT_SECRET`; example env file corrected | rotate any secret that was ever deployed from the old example (it was silently ignored) |
| T5 | Provider outage / latency | Provider abstraction, stub provider, per-stage timings, locust test | P95 not yet measured on real corpus |

## Ethics / data
The corpus is internal company material. Before publishing any dataset, anonymise names and ticket
ids, obtain written permission, and keep gold sets in a private location if they quote documents.
