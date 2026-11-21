"""Recall@k and MRR against the labelled query->relevant-passage set (proposal
§evalmethod, O2/RQ1: Recall@5 >= 0.85, MRR >= 0.75, >=10pp over BM25-only).

Written purely against `Retriever`/`ScoredPassage`, so the same functions run
unchanged over a BM25-only retriever, the full hybrid+rerank pipeline, or a
stub — the retrieval-vs-baseline comparison is a config swap, not new code.
"""

from dataclasses import dataclass

from ragapp.modules.retrieval.base import ScoredPassage


@dataclass(frozen=True)
class LabelledQuery:
    query: str
    relevant_passage_ids: set[str]


def recall_at_k(retrieved: list[ScoredPassage], relevant_passage_ids: set[str], k: int) -> float:
    if not relevant_passage_ids:
        return 0.0
    retrieved_ids = {p.passage_id for p in retrieved[:k]}
    hits = retrieved_ids & relevant_passage_ids
    return len(hits) / len(relevant_passage_ids)


def reciprocal_rank(retrieved: list[ScoredPassage], relevant_passage_ids: set[str]) -> float:
    for rank, passage in enumerate(retrieved, start=1):
        if passage.passage_id in relevant_passage_ids:
            return 1.0 / rank
    return 0.0


@dataclass(frozen=True)
class RetrievalEvalResult:
    mean_recall_at_k: float
    mean_reciprocal_rank: float
    num_queries: int


async def evaluate_retriever(
    retriever, labelled_queries: list[LabelledQuery], access_filter, k: int = 5
) -> RetrievalEvalResult:
    recalls, rrs = [], []
    for lq in labelled_queries:
        retrieved = await retriever.search(lq.query, access_filter, top_k=max(k, 20))
        recalls.append(recall_at_k(retrieved, lq.relevant_passage_ids, k))
        rrs.append(reciprocal_rank(retrieved, lq.relevant_passage_ids))

    n = len(labelled_queries) or 1
    return RetrievalEvalResult(
        mean_recall_at_k=sum(recalls) / n,
        mean_reciprocal_rank=sum(rrs) / n,
        num_queries=len(labelled_queries),
    )
