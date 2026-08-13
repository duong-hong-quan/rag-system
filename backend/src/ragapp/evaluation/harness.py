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

from ragapp.evaluation.retrieval_metrics import LabelledQuery, evaluate_retriever
from ragapp.retrieval.access_filter import AccessFilter
from ragapp.retrieval.stub_retriever import StubRetriever


def load_labelled_queries(path: Path) -> list[LabelledQuery]:
    queries = []
    with path.open() as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            queries.append(
                LabelledQuery(
                    query=row["query"], relevant_passage_ids=set(row["relevant_passage_ids"])
                )
            )
    return queries


def build_retriever(name: str):
    if name == "stub":
        return StubRetriever()
    raise NotImplementedError(
        f"Retriever '{name}' requires a live DB session; run via the eval harness "
        "once Postgres+pgvector is provisioned (see backend/src/ragapp/orchestration/factory.py)."
    )


async def main() -> None:
    parser = argparse.ArgumentParser(description="Run offline retrieval evaluation.")
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--retriever", choices=["stub", "bm25", "dense", "hybrid"], default="stub")
    parser.add_argument("--k", type=int, default=5)
    parser.add_argument("--access-tags", nargs="*", default=["public", "internal", "confidential"])
    args = parser.parse_args()

    labelled_queries = load_labelled_queries(args.dataset)
    retriever = build_retriever(args.retriever)
    access_filter = AccessFilter.from_tags(args.access_tags)

    result = await evaluate_retriever(retriever, labelled_queries, access_filter, k=args.k)
    print(f"num_queries        = {result.num_queries}")
    print(f"recall@{args.k}          = {result.mean_recall_at_k:.3f}  (target >= 0.85)")
    print(f"mean_reciprocal_rank = {result.mean_reciprocal_rank:.3f}  (target >= 0.75)")


if __name__ == "__main__":
    asyncio.run(main())
