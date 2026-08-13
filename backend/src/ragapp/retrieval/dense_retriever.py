"""Dense retrieval via pgvector kNN, access-filtered before the ORDER BY scan
(see ChunkRepository.search_by_vector)."""

from sqlalchemy.ext.asyncio import AsyncSession

from ragapp.embedding.base import EmbeddingModel
from ragapp.persistence.repositories.chunk_repo import ChunkRepository
from ragapp.retrieval.access_filter import AccessFilter
from ragapp.retrieval.base import ScoredPassage


class DenseRetriever:
    def __init__(self, session: AsyncSession, embedder: EmbeddingModel) -> None:
        self._chunks = ChunkRepository(session)
        self._embedder = embedder

    async def search(
        self, query: str, access_filter: AccessFilter, top_k: int
    ) -> list[ScoredPassage]:
        query_embedding = self._embedder.embed_query(query)
        rows = await self._chunks.search_by_vector(query_embedding, access_filter, top_k)
        return [
            ScoredPassage(
                passage_id=str(chunk.id),
                document_id=str(chunk.document_version_id),
                text=chunk.text,
                # cosine_distance: smaller is better -> convert to a similarity score
                score=1.0 - float(distance),
                access_tag=chunk.access_tag,
                source_rank=rank,
                source_retriever="dense",
            )
            for rank, (chunk, distance) in enumerate(rows, start=1)
        ]
