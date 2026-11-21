"""On host: rerank dumped hybrid candidates on GPU (MPS) and score Recall@5 / MRR with bootstrap CIs.

Usage: python rerank_gpu.py candidates.json out.json MODEL DEVICE N_CANDIDATES MAX_LENGTH
"""
import json
import sys
import time

import numpy as np
import torch
from sentence_transformers import CrossEncoder

from ragapp.evaluation.stats import bootstrap_ci, paired_bootstrap, percentile

dump_p, out_p, model_name, device, n_cand, max_len = sys.argv[1:7]
n_cand, max_len = int(n_cand), int(max_len)
data = json.load(open(dump_p))
texts = data["texts"]
K = 5


def score(order, gold):
    gold = set(gold)
    rec = len(gold & set(order[:K])) / len(gold)
    rank = next((i + 1 for i, p in enumerate(order) if p in gold), None)
    return rec, (1.0 / rank if rank else 0.0)


ce = CrossEncoder(model_name, max_length=max_len, device=device)
ce.predict([("warm up", "warm up passage")] * 4)  # exclude one-off kernel compilation from timings

arms = {"hybrid": [], "rerank_rewritten": [], "rerank_raw": []}
lat = {"rerank_rewritten": [], "rerank_raw": []}
for q in data["queries"]:
    cands = q["candidates"]
    arms["hybrid"].append(score(cands, q["gold"]))
    for arm, text in (("rerank_rewritten", q["rewritten"]), ("rerank_raw", q["query"])):
        head, tail = cands[:n_cand], cands[n_cand:]
        t0 = time.perf_counter()
        s = ce.predict([(text, texts[p]) for p in head], batch_size=n_cand)
        if device == "mps":
            torch.mps.synchronize()
        lat[arm].append((time.perf_counter() - t0) * 1000)
        order = [head[i] for i in np.argsort(-np.asarray(s))] + tail
        arms[arm].append(score(order, q["gold"]))

base_rec = [r for r, _ in arms["hybrid"]]
report = {"model": model_name, "device": device, "rerank_candidates": n_cand, "max_length": max_len,
          "n_queries": len(data["queries"]), "retrieval_config": data["config"], "results": {}}
for arm, vals in arms.items():
    rec = [r for r, _ in vals]
    rr = [m for _, m in vals]
    entry = {"recall@5": bootstrap_ci(rec, seed=13).fmt(), "mrr": bootstrap_ci(rr, seed=13).fmt()}
    if arm in lat:
        entry["rerank_ms_p50"] = round(percentile(lat[arm], 50), 1)
        entry["rerank_ms_p95"] = round(percentile(lat[arm], 95), 1)
        for name, sys_v, base_v in (("recall@5", rec, base_rec), ("mrr", rr, [m for _, m in arms["hybrid"]])):
            d = paired_bootstrap(sys_v, base_v, seed=13)
            entry[f"{name}_diff_vs_hybrid"] = {"mean_diff": round(d.mean_diff, 3), "ci": d.ci.fmt(), "p": round(d.p_value, 3)}
    report["results"][arm] = entry
    print(arm, json.dumps(entry), flush=True)
json.dump(report, open(out_p, "w"), indent=1)
