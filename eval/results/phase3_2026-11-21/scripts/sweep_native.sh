#!/bin/sh
# Runs inside the backend container. Tune on dev, then evaluate test once with the dev-best config.
set -e
cd /app
export RAGAPP_PIPELINE_FIXED_K=true RAGAPP_AGGREGATE_BOOST_ENABLED=false
R=/tmp/eval/reports
D=/tmp/eval/datasets
for p in $(pgrep -f probe2.py); do kill "$p"; done || true

for s in dev test; do
  python -m ragapp.evaluation.resolve_gold --dataset $D/$s.jsonl --out $D/${s}_resolved.jsonl \
    --from-db --report $R/native_resolve_$s.json 2>&1 | tail -1
done

summ() {
  python - "$1" "$2" <<'EOF'
import json, sys
r = json.load(open(sys.argv[1]))["results"]
h, b, d = r["hybrid"], r["bm25"], r["dense"]
print(sys.argv[2], "| hybrid", h["recall@5"], "mrr", h["mrr"], "p95", h["latency_ms_p95"],
      "| bm25", b["recall@5"], b["mrr"], "| dense", d["recall@5"], d["mrr"],
      "| diff", h.get("recall@5_diff_vs_bm25"), flush=True)
EOF
}

for cfg in "60 1.0" "60 0.7" "60 0.5" "60 0.3" "20 1.0" "20 0.5"; do
  set -- $cfg
  RAGAPP_RRF_K=$1 RAGAPP_HYBRID_DENSE_WEIGHT=$2 python -m ragapp.evaluation.run_experiments \
    --dataset $D/dev_resolved.jsonl --k 5 --out $R/native_dev_k$1_wd$2.json >/dev/null 2>&1
  summ $R/native_dev_k$1_wd$2.json "dev k=$1 wd=$2"
done

BEST=$(python - <<'EOF'
import glob, json, re
best = None
for f in glob.glob("/tmp/eval/reports/native_dev_k*_wd*.json"):
    h = json.load(open(f))["results"]["hybrid"]
    rec = float(h["recall@5"].split()[0]); mrr = float(h["mrr"].split()[0])
    k, wd = re.search(r"k(\d+)_wd([\d.]+)\.json", f).groups()
    if best is None or (rec, mrr) > best[0]:
        best = ((rec, mrr), k, wd)
print(best[1], best[2])
EOF
)
set -- $BEST
echo "dev-best: rrf_k=$1 dense_weight=$2"
RAGAPP_RRF_K=$1 RAGAPP_HYBRID_DENSE_WEIGHT=$2 python -m ragapp.evaluation.run_experiments \
  --dataset $D/test_resolved.jsonl --k 5 --out $R/native_test_final.json >/dev/null 2>&1
summ $R/native_test_final.json "TEST k=$1 wd=$2"
