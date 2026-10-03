import asyncio

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.embedding.base import EmbeddingModel
from ragapp.modules.retrieval.access_filter import AccessFilter
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.passage_factory import passage_from_hit
from ragapp.modules.retrieval.repository import ChunkRepository


class DenseRetriever:
    def __init__(self, session: AsyncSession, embedder: EmbeddingModel) -> None:
        self._chunks = ChunkRepository(session)
        self._embedder = embedder

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        query_embedding = await asyncio.to_thread(self._embedder.embed_query, query)
        hits = await self._chunks.search_by_vector(query_embedding, access_filter, top_k)
        # `hit.score` is the cosine distance; convert to similarity.
        return [
            passage_from_hit(hit, score=1.0 - hit.score, rank=rank, retriever="dense")
            for rank, hit in enumerate(hits, start=1)
        ]
