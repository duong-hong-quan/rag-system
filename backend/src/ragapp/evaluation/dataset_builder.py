"""Step 1 of the labelled-eval-set protocol (proposal §evalmethod): for each
sampled query, retrieve a bounded candidate pool from the real corpus for
human annotators to judge. Annotators judge candidates, not the whole
corpus — reading every chunk per query doesn't scale past a handful of
documents.

The rest of the protocol (steps 2-4: two annotators judge, adjudicate
disagreements, hold out the final set) is pure-Python and dependency-free —
see ``eval/datasets/build_dataset.py`` for those.

Usage (from backend/, with Postgres+pgvector reachable and the corpus
already ingested via POST /ingest):

    python -m ragapp.evaluation.dataset_builder \\
        --queries ../eval/datasets/queries_seed.jsonl \\
        --output ../eval/datasets/candidates.jsonl \\
        --retriever hybrid --top-k 20
"""

import argparse
import asyncio
import json
from pathlib import Path

from ragapp.core.db import session_scope
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import Retriever
from ragapp.modules.retrieval.bm25_retriever import BM25Retriever
from ragapp.modules.retrieval.dense_retriever import DenseRetriever
from ragapp.modules.retrieval.hybrid_retriever import HybridRetriever
from ragapp.modules.retrieval.stub_retriever import StubRetriever

_ALL_TAGS = ["public", "internal", "confidential"]


def _build_retriever(name: str, session) -> Retriever:
    if name == "stub":
        return StubRetriever()
    if name == "bm25":
        return BM25Retriever(session)
    if name == "dense":
        return DenseRetriever(session, get_embedder())
    if name == "hybrid":
        return HybridRetriever(BM25Retriever(session), DenseRetriever(session, get_embedder()))
    raise ValueError(f"Unknown retriever: {name}")


def _load_seed_queries(path: Path) -> list[dict]:
    """Each line: {"query": str, "access_tag": str (optional)} — the raw
    sample of real user queries, step 1 of the protocol. This file is
    hand-curated (or sampled from real query logs); nothing here generates
    the queries themselves."""
    rows = []
    with path.open() as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


async def generate_candidates(
    queries_path: Path, output_path: Path, retriever_name: str, top_k: int
) -> None:
    seed_queries = _load_seed_queries(queries_path)
    if not seed_queries:
        raise ValueError(f"No queries found in {queries_path}")

    async with session_scope() as session:
        retriever = _build_retriever(retriever_name, session)
        rows = []
        for row in seed_queries:
            access_tag = row.get("access_tag")
            access_filter = AccessFilter.from_tags([access_tag] if access_tag else _ALL_TAGS)
            candidates = await retriever.search(row["query"], access_filter, top_k)
            rows.append(
                {
                    "query": row["query"],
                    "access_tag": access_tag,
                    "candidates": [
                        {
                            "passage_id": c.passage_id,
                            "document_id": c.document_id,
                            "text": c.text,
                            # Annotator fills this in with true/false; left
                            # unset so an unfilled row is easy to detect.
                            "relevant": None,
                        }
                        for c in candidates
                    ],
                }
            )

    with output_path.open("w") as f:
        for row in rows:
            f.write(json.dumps(row) + "\n")

    empty = sum(1 for row in rows if not row["candidates"])
    print(f"wrote {len(rows)} queries to {output_path}")
    if empty:
        print(
            f"warning: {empty} queries returned zero candidates "
            "(corpus not ingested yet, or access_tag has no matching chunks)"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate annotator candidate pools.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    gen = subparsers.add_parser(
        "generate-candidates", help="Retrieve a candidate pool per query for annotators to judge."
    )
    gen.add_argument("--queries", type=Path, required=True)
    gen.add_argument("--output", type=Path, required=True)
    gen.add_argument("--retriever", choices=["stub", "bm25", "dense", "hybrid"], default="hybrid")
    gen.add_argument("--top-k", type=int, default=20)

    args = parser.parse_args()
    asyncio.run(generate_candidates(args.queries, args.output, args.retriever, args.top_k))


if __name__ == "__main__":
    main()
