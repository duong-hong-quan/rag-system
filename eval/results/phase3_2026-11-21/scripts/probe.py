"""In-memory retrieval probe: compares embeddings, fusion and rerankers on exported chunks.

Usage (inside backend container): python probe.py /tmp/eval/chunks_export.jsonl dev.jsonl test.jsonl
"""
import json
import sys
import time
from collections import defaultdict

import numpy as np
from rank_bm25 import BM25Okapi
from sentence_transformers import CrossEncoder, SentenceTransformer

from ragapp.modules.retrieval.tokenizer import tokenize

K = 5
chunks = [json.loads(line) for line in open(sys.argv[1])]
ids = [str(c["id"]) for c in chunks]
texts = [c["text"] for c in chunks]


def load(path):
    rows = [json.loads(line) for line in open(path)]
    return [r for r in rows if r.get("answerable", True) and r.get("relevant_passage_ids")]


splits = {"dev": load(sys.argv[2]), "test": load(sys.argv[3])}


def q_text(r, with_history):
    if with_history and r.get("history"):
        prev = " ".join(h["content"] for h in r["history"] if h["role"] == "user")
        return prev + " " + r["query"]
    return r["query"]


def metrics(rank_fn, rows, with_history=False):
    rec, rr, by = [], [], defaultdict(list)
    for r in rows:
        order = rank_fn(q_text(r, with_history))
        gold = set(r["relevant_passage_ids"])
        top = [ids[i] for i in order[:K]]
        rc = len(gold & set(top)) / len(gold)
        rank = next((n + 1 for n, i in enumerate(order) if ids[i] in gold), None)
        rec.append(rc)
        rr.append(1 / rank if rank else 0)
        by[r["qtype"]].append(rc)
    return np.mean(rec), np.mean(rr), {k: round(float(np.mean(v)), 2) for k, v in by.items()}


bm25 = BM25Okapi([tokenize(t) for t in texts])


def bm25_rank(q):
    return list(np.argsort(-bm25.get_scores(tokenize(q))))


def rrf(orders, weights, k=60):
    s = defaultdict(float)
    for o, w in zip(orders, weights):
        for n, i in enumerate(o[:50]):
            s[i] += w / (k + n + 1)
    return sorted(s, key=lambda i: -s[i])


MODELS = {
    "minilm_en": ("sentence-transformers/all-MiniLM-L6-v2", "", ""),
    "para_multi_minilm": ("sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2", "", ""),
    "e5_small_multi": ("intfloat/multilingual-e5-small", "query: ", "passage: "),
    "bge_m3": ("BAAI/bge-m3", "", ""),
}
results = []


def report(name, fn, hist=False):
    for sp, rows in splits.items():
        t0 = time.perf_counter()
        r, m, by = metrics(fn, rows, hist)
        ms = (time.perf_counter() - t0) / len(rows) * 1000
        results.append({"arm": name, "split": sp, "recall@5": round(float(r), 3), "mrr": round(float(m), 3), "ms_per_q": round(ms, 1), "by_qtype": by})
        print(json.dumps(results[-1], ensure_ascii=False), flush=True)


# token truncation check for the current model
st = SentenceTransformer(MODELS["minilm_en"][0])
lens = [len(st.tokenizer(t)["input_ids"]) for t in texts]
print(json.dumps({"minilm_max_seq": st.max_seq_length, "chunk_wordpieces_median": int(np.median(lens)), "share_truncated": round(float(np.mean([n > st.max_seq_length for n in lens])), 2)}), flush=True)

report("bm25", bm25_rank)
report("bm25+history", bm25_rank, hist=True)

dense_rank = {}
for name, (mid, qp, pp) in MODELS.items():
    m = st if name == "minilm_en" else SentenceTransformer(mid)
    E = m.encode([pp + t for t in texts], normalize_embeddings=True, batch_size=8)

    def rank(q, m=m, E=E, qp=qp):
        v = m.encode([qp + q], normalize_embeddings=True)[0]
        return list(np.argsort(-(E @ v)))

    dense_rank[name] = rank
    report(f"dense:{name}", rank)

for name, dr in dense_rank.items():
    for w in (1.0, 0.5):
        report(f"rrf(bm25,{name},wd={w})", lambda q, dr=dr, w=w: rrf([bm25_rank(q), dr(q)], [1.0, w]), hist=True)

best = max((r for r in results if r["split"] == "dev" and r["arm"].startswith("rrf")), key=lambda r: (r["recall@5"], r["mrr"]))
print("best_fusion_on_dev", best["arm"], flush=True)
best_name = best["arm"].split(",")[1]
best_w = float(best["arm"].split("wd=")[1].rstrip(")"))
fuse = lambda q: rrf([bm25_rank(q), dense_rank[best_name](q)], [1.0, best_w])  # noqa: E731

for rname in ("cross-encoder/mmarco-mMiniLMv2-L12-H384-v1", "BAAI/bge-reranker-v2-m3"):
    ce = CrossEncoder(rname, max_length=512)

    def rr_rank(q, ce=ce, n=20):
        cand = fuse(q)[:n]
        s = ce.predict([(q, texts[i]) for i in cand], batch_size=8)
        return [cand[i] for i in np.argsort(-np.asarray(s))] + fuse(q)[n:]

    report(f"fusion+rerank:{rname.split('/')[1]}", rr_rank, hist=True)

json.dump(results, open("/tmp/eval/reports/probe.json", "w"), ensure_ascii=False, indent=1)
