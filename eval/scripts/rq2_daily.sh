#!/bin/sh
# RQ2 on the Gemini Free Tier (20 requests / day / model): run once a day until done.
#
#   eval/scripts/rq2_daily.sh
#
# Each run resumes where the previous one stopped:
#   1. generates answers for eval/datasets/rq2_sample20.jsonl with ONE model
#      (RAGAPP_GEMINI_FALLBACK=false, so no answer comes from a fallback model);
#   2. scores faithfulness and answer relevancy with ONE judge model;
#   3. stops cleanly on HTTP 429 and keeps everything already done.
# State (answers, per-sample scores) lives on the host in a git-ignored folder because it
# contains corpus text; only the summary is exported to eval/results/.
set -eu

REPO=$(cd "$(dirname "$0")/../.." && pwd)
DOCKER=${DOCKER:-docker}
command -v "$DOCKER" >/dev/null 2>&1 || DOCKER=/Applications/Docker.app/Contents/Resources/bin/docker
B=${BACKEND_CONTAINER:-rag-system-backend-1}
STATE="$REPO/eval/reports/phase3_2026-11-21/rq2"
RESULTS="$REPO/eval/results/phase3_2026-11-21"
GENERATOR=${RQ2_GENERATOR:-gemini-3-flash-preview}
JUDGE=${RQ2_JUDGE:-gemini-3.5-flash}
TAU=${RQ2_TAU:-0.51}
mkdir -p "$STATE" "$RESULTS"

KEY=$(grep -E '^RAGAPP_GEMINI_API_KEY=' "$REPO/.env" | cut -d= -f2-)
[ -n "$KEY" ] || { echo "RAGAPP_GEMINI_API_KEY missing in .env" >&2; exit 1; }

# Keep the container's code and eval dependencies in sync with the repo.
"$DOCKER" cp "$REPO/backend/src/ragapp/." "$B:/app/src/ragapp/"
"$DOCKER" exec "$B" python -c "import ragas, langchain_google_genai, langchain_huggingface" 2>/dev/null \
  || "$DOCKER" exec "$B" pip install -q "ragas>=0.4,<0.5" "langchain-google-genai>=4.5" "langchain-huggingface>=1.2"
"$DOCKER" exec "$B" mkdir -p /tmp/eval/rq2
"$DOCKER" cp "$REPO/eval/datasets/rq2_sample20.jsonl" "$B:/tmp/eval/rq2/sample.jsonl"
for f in answers.jsonl ragas_cache.jsonl; do
  [ -f "$STATE/$f" ] && "$DOCKER" cp "$STATE/$f" "$B:/tmp/eval/rq2/$f"
done

ENV="-e RAGAPP_GEMINI_API_KEY=$KEY -e RAGAPP_LLM_PROVIDER=gemini -e RAGAPP_LLM_MODEL=$GENERATOR \
 -e RAGAPP_GEMINI_FALLBACK=false -e RAGAPP_GUARDRAIL_TAU=$TAU -e RAGAPP_PIPELINE_FIXED_K=true \
 -e RAGAPP_AGGREGATE_BOOST_ENABLED=false -e RAGAPP_RAGAS_JUDGE_MODEL=$JUDGE -e RAGAPP_RAGAS_WORKERS=1"

echo "== generation ($GENERATOR)"
# shellcheck disable=SC2086
"$DOCKER" exec -w /app $ENV "$B" python -m ragapp.evaluation.run_experiments \
  --dataset /tmp/eval/rq2/sample.jsonl --answers-out /tmp/eval/rq2/answers.jsonl \
  --ablations full_pipeline --resume 2>&1 | grep -E "stopped early|wrote answers" || true
"$DOCKER" cp "$B:/tmp/eval/rq2/answers.jsonl" "$STATE/answers.jsonl" 2>/dev/null || true

echo "== scoring ($JUDGE)"
# shellcheck disable=SC2086
"$DOCKER" exec -w /app $ENV "$B" python -m ragapp.evaluation.ragas_run \
  --answers /tmp/eval/rq2/answers.jsonl --cache /tmp/eval/rq2/ragas_cache.jsonl \
  --metrics faithfulness answer_relevancy --out /tmp/eval/rq2/summary.json 2>&1 \
  | grep -E "^scored|stopped_on_quota|remaining" || true
"$DOCKER" cp "$B:/tmp/eval/rq2/ragas_cache.jsonl" "$STATE/ragas_cache.jsonl" 2>/dev/null || true
"$DOCKER" cp "$B:/tmp/eval/rq2/summary.json" "$RESULTS/rq2_ragas_sample20.json" 2>/dev/null || true

# Metrics-only per-sample export (no answer or context text).
python3 - "$STATE" "$RESULTS" "$GENERATOR" <<'EOF'
import json, sys, pathlib
state, results, generator = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3]
answers = [json.loads(l) for l in (state / "answers.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()] if (state / "answers.jsonl").exists() else []
cache = [json.loads(l) for l in (state / "ragas_cache.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()] if (state / "ragas_cache.jsonl").exists() else []
scores = {r["query"]: r for r in cache}
rows = []
for i, a in enumerate(answers):
    s = scores.get(a["query"], {})
    rows.append({"idx": i, "qtype": a.get("qtype"), "abstained": a["abstained"], "confidence": round(a["confidence"], 4),
                 "generator_model": a.get("generator_model"), "faithfulness": s.get("faithfulness"),
                 "answer_relevancy": s.get("answer_relevancy"), "judge_model": s.get("judge_model")})
out = {"sample": "eval/datasets/rq2_sample20.jsonl", "n_sample": 20, "n_answered_rows": len(answers),
       "n_scored": sum(r["faithfulness"] is not None for r in rows), "intended_generator": generator, "rows": rows}
(results / "rq2_per_sample.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
print(f"progress: {out['n_answered_rows']}/20 answered, {out['n_scored']} scored")
EOF
