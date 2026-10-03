"""Optional extension (proposal §components, Nguyen et al. 2025): clusters
sentences by embedding similarity before splitting, for more topically
coherent chunks than fixed windows. Explicitly a stretch goal — the plan
treats fixed-window-only as the MVP cut line (plan §5)."""

from ragapp.embedding.base import EmbeddingModel
from ragapp.modules.ingestion.chunking.base import TextChunk


class HierarchicalSemanticChunker:
    def __init__(self, embedder: EmbeddingModel, similarity_threshold: float = 0.6) -> None:
        self._embedder = embedder
        self._similarity_threshold = similarity_threshold

    def chunk(self, text: str) -> list[TextChunk]:
        raise NotImplementedError(
            "Hierarchical/semantic segmentation is a planned stretch goal (see "
            "implementation plan §5). Use FixedWindowChunker for the MVP."
        )
