"""Default MVP chunker (proposal §components): fixed-size overlapping window,
cheap and predictable. Token count is approximated by whitespace-splitting
rather than a real tokenizer — swap in a model-specific tokenizer if chunk
boundaries need to match the embedding model's token budget exactly."""

import re

from ragapp.modules.ingestion.chunking.base import TextChunk


def _is_table_separator(line: str) -> bool:
    clean = line.strip()
    return bool(re.match(r"^\|?(\s*:?-+:?\s*\|)+\s*$", clean))


def _build_chunk_text(
    lines: list[str],
    active_table_header: list[str] | None,
    current_sheet_header: str | None = None,
) -> str:
    if not lines:
        return ""

    body = "".join(lines).strip()
    if not body:
        return ""

    if active_table_header:
        col_names_line = None
        for h in active_table_header:
            if "|" in h and not _is_table_separator(h):
                col_names_line = h.strip()
                break

        has_col_names = bool(col_names_line and any(line.strip() == col_names_line for line in lines))
        first_few = [line.strip() for line in lines if line.strip()][:3]
        has_table_rows = any(line.startswith("|") for line in first_few)

        if has_table_rows and not has_col_names:
            clean_lines = list(lines)
            while clean_lines and _is_table_separator(clean_lines[0]):
                clean_lines.pop(0)
            header_prefix = "".join(active_table_header).strip()
            content = "".join(clean_lines).strip()
            body = f"{header_prefix}\n{content}" if content else header_prefix

    if current_sheet_header:
        has_sheet = any(
            ln.strip().startswith("### Sheet:") or ln.strip().startswith("## Sheet:")
            for ln in body.splitlines()
        )
        if not has_sheet:
            body = f"{current_sheet_header}\n\n{body}"

    return body


class FixedWindowChunker:
    def __init__(self, chunk_size_tokens: int = 384, overlap_ratio: float = 0.15) -> None:
        self._chunk_size = chunk_size_tokens
        self._overlap = int(chunk_size_tokens * overlap_ratio)

    @property
    def chunk_size(self) -> int:
        return self._chunk_size

    @property
    def overlap(self) -> int:
        return self._overlap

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
        active_table_header: list[str] | None = None
        current_sheet_header: str | None = None

        for i, line in enumerate(lines):
            stripped_line = line.strip()

            # Sheet-aware boundary: When encountering a new sheet header, flush previous content
            # so chunks never cross sheet boundaries or mix different screens.
            if stripped_line.startswith("### Sheet:") or stripped_line.startswith("## Sheet:"):
                if current_lines:
                    chunk_str = _build_chunk_text(current_lines, active_table_header, current_sheet_header)
                    if chunk_str:
                        chunks.append(TextChunk(index=chunk_idx, text=chunk_str))
                        chunk_idx += 1
                    current_lines = []
                    current_words = 0
                    active_table_header = None
                current_sheet_header = stripped_line

            # Track active table header
            if i + 1 < len(lines) and _is_table_separator(lines[i + 1]) and "|" in line:
                active_table_header = [line, lines[i + 1]]
            elif line.strip().startswith("#") and not (
                line.strip().startswith("### Sheet:") or line.strip().startswith("## Sheet:")
            ):
                if not ("|" in line or (i + 1 < len(lines) and _is_table_separator(lines[i + 1]))):
                    active_table_header = None

            line_words = len(line.split())
            if current_words + line_words > self._chunk_size and current_lines:
                chunk_str = _build_chunk_text(current_lines, active_table_header, current_sheet_header)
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
            chunk_str = _build_chunk_text(current_lines, active_table_header, current_sheet_header)
            if chunk_str:
                chunks.append(TextChunk(index=chunk_idx, text=chunk_str))

        return chunks
