"""Single place that decides which lexical retriever feeds hybrid fusion.

`fts` is Postgres full-text search (`ts_rank`), cheap at any corpus size but not BM25.
`bm25_full` is true Okapi BM25 over every chunk visible to the caller (project + access
tags), rebuilt per retriever instance; on the thesis corpus it is ~15 pp Recall@5 better
than FTS, at the cost of loading the project's chunks for each request.
"""

from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.modules.retrieval.base import Retriever
from ragapp.modules.retrieval.bm25_retriever import BM25Retriever
from ragapp.modules.retrieval.lexical_bm25 import FullCorpusBM25Retriever

LexicalBackend = Literal["fts", "bm25_full"]


def build_lexical_retriever(session: AsyncSession, backend: LexicalBackend) -> Retriever:
    if backend == "bm25_full":
        return FullCorpusBM25Retriever(session)
    return BM25Retriever(session)
