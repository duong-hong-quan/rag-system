"""The SAME configured instance must be used at ingestion and query time —
inject via `core.config` / DI, never let the two paths instantiate independently,
or embeddings become incomparable without anyone noticing."""

from typing import Protocol


class EmbeddingModel(Protocol):
    def embed_query(self, text: str) -> list[float]: ...

    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...
