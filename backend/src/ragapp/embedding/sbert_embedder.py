"""Local Sentence-BERT embedder — keeps corpus content off third-party APIs
(confidentiality constraint, proposal §scope) and avoids per-token embedding cost."""

from functools import lru_cache

from sentence_transformers import SentenceTransformer

from ragapp.core.config import get_settings
from ragapp.modules.query_pipeline.cache import query_embedding_cache


class SBERTEmbedder:
    def __init__(self, model_name: str | None = None) -> None:
        settings = get_settings()
        self._model_name = model_name or settings.embedding_model_name
        self._model = SentenceTransformer(self._model_name)
        self._query_prefix = settings.embedding_query_prefix
        self._passage_prefix = settings.embedding_passage_prefix

    def embed_query(self, text: str) -> list[float]:
        cached = query_embedding_cache.get(self._model_name, text)
        if cached is not None:
            return cached
        vector: list[float] = self._model.encode(
            self._query_prefix + text, normalize_embeddings=True
        ).tolist()
        query_embedding_cache.set(self._model_name, text, vector)
        return vector

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        # Batched: ingestion pushes many chunks through at once.
        prefixed = [self._passage_prefix + t for t in texts]
        return self._model.encode(prefixed, normalize_embeddings=True, batch_size=32).tolist()


@lru_cache
def get_embedder() -> SBERTEmbedder:
    """Process-wide singleton so ingestion and query paths share one loaded model."""
    return SBERTEmbedder()
