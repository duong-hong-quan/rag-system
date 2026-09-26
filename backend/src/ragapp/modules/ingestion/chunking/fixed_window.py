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
        clean_text = text.strip()
        if not clean_text:
            return []

        lines = clean_text.splitlines(keepends=True)
        # Pre-split individual lines that exceed chunk_size
        step = max(self._chunk_size - self._overlap, 1)
        normalized_lines: list[str] = []
        for line in lines:
            words = line.split()
            if len(words) > self._chunk_size:
                for s in range(0, len(words), step):
                    normalized_lines.append(" ".join(words[s : s + self._chunk_size]) + "\n")
                    if s + self._chunk_size >= len(words):
                        break
            else:
                normalized_lines.append(line)
        lines = normalized_lines

        if len(lines) <= 1:
            words = clean_text.split()
            if not words:
                return []
            chunks = []
            for index, start in enumerate(range(0, len(words), step)):
                window = words[start : start + self._chunk_size]
                if not window:
                    break
                chunks.append(TextChunk(index=index, text=" ".join(window)))
                if start + self._chunk_size >= len(words):
                    break
            return chunks

        chunks = []
        current_lines: list[str] = []
        current_words = 0
        chunk_idx = 0

        for line in lines:
            line_words = len(line.split())
            if current_words + line_words > self._chunk_size and current_lines:
                chunk_str = "".join(current_lines).strip()
                if chunk_str:
                    chunks.append(TextChunk(index=chunk_idx, text=chunk_str))
                    chunk_idx += 1

                overlap_lines: list[str] = []
                overlap_words = 0
                for prev_line in reversed(current_lines):
                    p_words = len(prev_line.split())
                    if (overlap_words + p_words <= self._overlap) or (
                        not overlap_lines and p_words < self._chunk_size
                    ):
                        overlap_lines.insert(0, prev_line)
                        overlap_words += p_words
                    else:
                        break
                current_lines = overlap_lines
                current_words = overlap_words

            current_lines.append(line)
            current_words += line_words

        if current_lines:
            chunk_str = "".join(current_lines).strip()
            if chunk_str:
                chunks.append(TextChunk(index=chunk_idx, text=chunk_str))

        return chunks
