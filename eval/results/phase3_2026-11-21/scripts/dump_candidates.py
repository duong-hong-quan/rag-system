"""Inside container: dump the hybrid top-50 per labelled query (same path as run_experiments).

Usage: python dump_candidates.py dataset_resolved.jsonl out.json
"""
import asyncio
import json
import sys

import ragapp.evaluation  # noqa: F401  (registers ORM mappers)
from ragapp.core.config import get_settings
from ragapp.core.db import session_scope
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.dense_retriever import DenseRetriever
from ragapp.modules.retrieval.hybrid_retriever import HybridRetriever
from ragapp.modules.retrieval.lexical_factory import build_lexical_retriever
from ragapp.rewriting.prompt_rewriter import PromptRewriter


async def main() -> None:
    s = get_settings()
    rows = [json.loads(line) for line in open(sys.argv[1])]
    rows = [r for r in rows if r.get("answerable", True) and r.get("relevant_passage_ids")]
    access = AccessFilter.from_tags(["public", "internal", "confidential"])
    rw = PromptRewriter()
    texts: dict[str, str] = {}
    out = []
    async with session_scope() as session:
        hybrid = HybridRetriever(
            build_lexical_retriever(session, s.hybrid_lexical),
            DenseRetriever(session, get_embedder()),
            rrf_k=s.rrf_k,
            bm25_weight=s.hybrid_bm25_weight,
            dense_weight=s.hybrid_dense_weight,
        )
        for r in rows:
            rq = await rw.rewrite(r["query"])
            cands = await hybrid.search(rq, access, max(5, s.retrieval_top_k))
            for c in cands:
                texts[c.passage_id] = c.text
            out.append({"query": r["query"], "rewritten": rq, "qtype": r["qtype"],
                        "candidates": [c.passage_id for c in cands], "gold": r["relevant_passage_ids"]})
    json.dump({"config": {"rrf_k": s.rrf_k, "w_dense": s.hybrid_dense_weight, "top_k": s.retrieval_top_k},
               "queries": out, "texts": texts}, open(sys.argv[2], "w"), ensure_ascii=False)
    print("dumped", len(out), "queries,", len(texts), "chunks")


asyncio.run(main())
