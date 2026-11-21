"""Does PromptRewriter output hurt dense retrieval? Dense recall@5 on dev: raw vs rewritten vs +history."""
import asyncio
import json
import sys

from ragapp.core.db import session_scope
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.dense_retriever import DenseRetriever
from ragapp.modules.retrieval.lexical_bm25 import FullCorpusBM25Retriever
from ragapp.rewriting.prompt_rewriter import PromptRewriter

rows = [json.loads(line) for line in open(sys.argv[1])]
rows = [r for r in rows if r.get("answerable", True) and r.get("relevant_passage_ids")]


async def main() -> None:
    access = AccessFilter.from_tags(["public", "internal", "confidential"])
    rw = PromptRewriter()
    async with session_scope() as s:
        arms = {"dense": DenseRetriever(s, get_embedder()), "bm25": FullCorpusBM25Retriever(s)}
        for name, ret in arms.items():
            for variant in ("raw", "rewritten", "rewritten+history"):
                rec = []
                for r in rows:
                    hist = r.get("history") or None
                    q = r["query"] if variant == "raw" else await rw.rewrite(
                        r["query"], hist if variant.endswith("history") else None
                    )
                    got = {p.passage_id for p in (await ret.search(q, access, 50))[:5]}
                    gold = set(r["relevant_passage_ids"])
                    rec.append(len(got & gold) / len(gold))
                print(name, variant, round(sum(rec) / len(rec), 3), flush=True)
        ex = rows[0]["query"]
        print("example:", ex, "=>", await rw.rewrite(ex))


asyncio.run(main())
