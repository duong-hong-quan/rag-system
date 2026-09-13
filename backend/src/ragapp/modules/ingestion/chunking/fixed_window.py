"""Default MVP chunker (proposal §components): fixed-size overlapping window,
cheap and predictable. Token count is approximated by whitespace-splitting
rather than a real tokenizer — swap in a model-specific tokenizer if chunk
boundaries need to match the embedding model's token budget exactly."""

from ragapp.ingestion.chunking.base import TextChunk


class FixedWindowChunker:
    def __init__(self, chunk_size_tokens: int = 384, overlap_ratio: float = 0.15) -> None:
        self._chunk_size = chunk_size_tokens
        self._overlap = int(chunk_size_tokens * overlap_ratio)

    def chunk(self, text: str) -> list[TextChunk]:
        words = text.split()
        if not words:
            return []

        step = max(self._chunk_size - self._overlap, 1)
        chunks = []
        for index, start in enumerate(range(0, len(words), step)):
            window = words[start : start + self._chunk_size]
            if not window:
                break
            chunks.append(TextChunk(index=index, text=" ".join(window)))
            if start + self._chunk_size >= len(words):
                break
        return chunks
