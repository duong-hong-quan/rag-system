"""Probe 2: re-chunk the corpus with native parsers (xlsx without the PDF detour) and re-score.

Gold ids are re-resolved against the new chunks with the same resolver (resolve_rows), so the
comparison with the DB chunking is like-for-like on the same silver evidence.

Usage: python probe2.py CORPUS_DIR silver.jsonl dev.jsonl test.jsonl
"""
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from rank_bm25 import BM25Okapi
from sentence_transformers import CrossEncoder, SentenceTransformer

from ragapp.evaluation.resolve_gold import resolve_rows
from ragapp.modules.ingestion.chunking.fixed_window import FixedWindowChunker
from ragapp.modules.ingestion.chunking.structure_aware import StructureAwareChunker
from ragapp.modules.ingestion.parsers.registry import detect_format, get_parser
from ragapp.modules.retrieval.tokenizer import tokenize

K = 5
corpus, silver_p, dev_p, test_p = (Path(a) for a in sys.argv[1:5])

chunks = []
for f in sorted(corpus.iterdir()):
    parsed = get_parser(detect_format(f.name)).parse(f.read_bytes())
    raw = StructureAwareChunker().chunk_blocks(parsed.blocks) if parsed.blocks else FixedWindowChunker().chunk(parsed.text)
    for n, c in enumerate(raw):
        chunks.append({"id": f"{f.name}#{n}", "filename": f.name, "text": c.text, "metadata": c.metadata})
print(json.dumps({"n_chunks": len(chunks), "avg_chars": int(np.mean([len(c["text"]) for c in chunks]))}), flush=True)

silver = [json.loads(line) for line in open(silver_p)]
resolved, rep = resolve_rows(silver, chunks)
print(json.dumps({"rows_unresolved": rep["rows_unresolved"], "ambiguous": rep["ambiguous_sheet_matches"]}), flush=True)
by_q = {r["query"]: r for r in resolved}


def split_rows(p):
    rows = [by_q[json.loads(line)["query"]] for line in open(p)]
    return [r for r in rows if r.get("answerable", True) and r.get("relevant_passage_ids")]


splits = {"dev": split_rows(dev_p), "test": split_rows(test_p)}
ids = [c["id"] for c in chunks]
texts = [c["text"] for c in chunks]


def q_text(r):
    prev = " ".join(h["content"] for h in r.get("history") or [] if h["role"] == "user")
    return (prev + " " + r["query"]).strip()


def run(name, fn):
    for sp, rows in splits.items():
        rec, rr, by = [], [], defaultdict(list)
        for r in rows:
            order = fn(q_text(r))
            gold = set(r["relevant_passage_ids"])
            rc = len(gold & {ids[i] for i in order[:K]}) / len(gold)
            rank = next((n + 1 for n, i in enumerate(order) if ids[i] in gold), None)
            rec.append(rc)
            rr.append(1 / rank if rank else 0)
            by[r["qtype"]].append(rc)
        out = {"arm": name, "split": sp, "n": len(rows), "recall@5": round(float(np.mean(rec)), 3), "mrr": round(float(np.mean(rr)), 3),
               "by_qtype": {k: round(float(np.mean(v)), 2) for k, v in by.items()}}
        print(json.dumps(out, ensure_ascii=False), flush=True)


bm25 = BM25Okapi([tokenize(t) for t in texts])
bm25_rank = lambda q: list(np.argsort(-bm25.get_scores(tokenize(q))))  # noqa: E731
run("native:bm25", bm25_rank)

dense = {}
for name, mid, qp, pp in (("e5_small_multi", "intfloat/multilingual-e5-small", "query: ", "passage: "), ("bge_m3", "BAAI/bge-m3", "", "")):
    m = SentenceTransformer(mid)
    E = m.encode([pp + t for t in texts], normalize_embeddings=True, batch_size=8)
    dense[name] = lambda q, m=m, E=E, qp=qp: list(np.argsort(-(E @ m.encode([qp + q], normalize_embeddings=True)[0])))
    run(f"native:dense:{name}", dense[name])


def rrf(orders, weights, k=60):
    s = defaultdict(float)
    for o, w in zip(orders, weights):
        for n, i in enumerate(o[:50]):
            s[i] += w / (k + n + 1)
    return sorted(s, key=lambda i: -s[i])


for name, dr in dense.items():
    for w in (1.0, 0.5):
        run(f"native:rrf(bm25,{name},wd={w})", lambda q, dr=dr, w=w: rrf([bm25_rank(q), dr(q)], [1.0, w]))

ce = CrossEncoder("BAAI/bge-reranker-v2-m3", max_length=512)
for name, dr in dense.items():
    fuse = lambda q, dr=dr: rrf([bm25_rank(q), dr(q)], [1.0, 1.0])  # noqa: E731

    def rr_rank(q, fuse=fuse, n=20):
        base = fuse(q)
        cand = base[:n]
        s = ce.predict([(q, texts[i]) for i in cand], batch_size=8)
        return [cand[i] for i in np.argsort(-np.asarray(s))] + base[n:]

    run(f"native:rrf(bm25,{name})+bge_rerank", rr_rank)
