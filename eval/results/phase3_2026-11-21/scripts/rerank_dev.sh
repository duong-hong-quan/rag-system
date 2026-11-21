#!/bin/sh
# Inside backend container: compare multilingual cross-encoders on the dev split (k=20, w_dense=0.5 defaults).
cd /app
export RAGAPP_PIPELINE_FIXED_K=true RAGAPP_AGGREGATE_BOOST_ENABLED=false
R=/tmp/eval/reports
D=/tmp/eval/datasets
summ() {
  python - "$1" "$2" <<'EOF'
import json, sys
r = json.load(open(sys.argv[1]))["results"]
for arm in ("bm25", "hybrid", "hybrid_rerank", "hybrid_rerank_rawq"):
    v = r[arm]
    print(sys.argv[2], arm, "R@5", v["recall@5"], "MRR", v["mrr"], "p50", v["latency_ms_p50"], "p95", v["latency_ms_p95"],
          "diff", (v.get("recall@5_diff_vs_bm25") or {}).get("ci"), flush=True)
EOF
}
for m in "BAAI/bge-reranker-v2-m3" "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1"; do
  tag=$(echo "$m" | sed 's#.*/##')
  RAGAPP_CROSS_ENCODER_MODEL=$m python -m ragapp.evaluation.run_experiments --dataset $D/dev_resolved.jsonl \
    --k 5 --rerank --out $R/rerank_dev_$tag.json > $R/rerank_dev_$tag.log 2>&1 || { echo "FAILED $tag"; tail -5 $R/rerank_dev_$tag.log; continue; }
  summ $R/rerank_dev_$tag.json "dev $tag"
done
echo DONE
