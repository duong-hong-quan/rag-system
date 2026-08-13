"""Local Sentence-BERT embedder — keeps corpus content off third-party APIs
(confidentiality constraint, proposal §scope) and avoids per-token embedding cost."""

from functools import lru_cache

from sentence_transformers import SentenceTransformer

from ragapp.core.config import get_settings


class SBERTEmbedder:
    def __init__(self, model_name: str | None = None) -> None:
        settings = get_settings()
        self._model = SentenceTransformer(model_name or settings.embedding_model_name)

    def embed_query(self, text: str) -> list[float]:
        return self._model.encode(text, normalize_embeddings=True).tolist()

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        # Batched: ingestion pushes many chunks through at once.
        return self._model.encode(texts, normalize_embeddings=True, batch_size=32).tolist()


@lru_cache
def get_embedder() -> SBERTEmbedder:
    """Process-wide singleton so ingestion and query paths share one loaded model."""
    return SBERTEmbedder()
