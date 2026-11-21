"""CLI entrypoint for the evaluation harness (proposal §evalmethod). Runs
retrieval metrics against a labelled JSONL set; RAGAS/human-eval reporting
compose on top of the same building blocks once real pipeline output exists.

Usage:
    python -m ragapp.evaluation.harness \\
        --dataset ../eval/datasets/queries.jsonl --retriever stub --k 5
"""

import argparse
import asyncio
import json
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.core.db import session_scope
from ragapp.embedding.sbert_embedder import get_embedder
from ragapp.evaluation.retrieval_metrics import LabelledQuery, evaluate_retriever
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.bm25_retriever import BM25Retriever
from ragapp.modules.retrieval.dense_retriever import DenseRetriever
from ragapp.modules.retrieval.hybrid_retriever import HybridRetriever
from ragapp.modules.retrieval.stub_retriever import StubRetriever


def load_labelled_queries(path: Path) -> list[LabelledQuery]:
    queries = []
    with path.open() as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            # Unanswerable rows have no gold passages; they are scored by abstention
            # (see abstention.py), not by recall/MRR.
            if row.get("answerable", True) is False or not row["relevant_passage_ids"]:
                continue
            queries.append(
                LabelledQuery(
                    query=row["query"], relevant_passage_ids=set(row["relevant_passage_ids"])
                )
            )
    return queries


def build_retriever(name: str, session: AsyncSession | None = None):
    if name == "stub":
        return StubRetriever()
    if session is None:
        raise ValueError(f"Retriever '{name}' requires an active database session.")
    if name == "bm25":
        return BM25Retriever(session)
    if name == "dense":
        return DenseRetriever(session, get_embedder())
    if name == "hybrid":
        return HybridRetriever(
            bm25=BM25Retriever(session),
            dense=DenseRetriever(session, get_embedder()),
        )
    raise ValueError(f"Unknown retriever: {name}")


async def main() -> None:
    parser = argparse.ArgumentParser(description="Run offline retrieval evaluation.")
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--retriever", choices=["stub", "bm25", "dense", "hybrid"], default="stub")
    parser.add_argument("--k", type=int, default=5)
    parser.add_argument("--access-tags", nargs="*", default=["public", "internal", "confidential"])
    args = parser.parse_args()

    labelled_queries = load_labelled_queries(args.dataset)
    access_filter = AccessFilter.from_tags(args.access_tags)

    if args.retriever == "stub":
        retriever = build_retriever("stub")
        result = await evaluate_retriever(retriever, labelled_queries, access_filter, k=args.k)
    else:
        async with session_scope() as session:
            retriever = build_retriever(args.retriever, session=session)
            result = await evaluate_retriever(retriever, labelled_queries, access_filter, k=args.k)

    print(f"num_queries          = {result.num_queries}")
    print(f"recall@{args.k}            = {result.mean_recall_at_k:.3f}  (target >= 0.85)")
    print(f"mean_reciprocal_rank = {result.mean_reciprocal_rank:.3f}  (target >= 0.75)")



if __name__ == "__main__":
    asyncio.run(main())
