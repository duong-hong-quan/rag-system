from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass(frozen=True)
class TextChunk:
    index: int
    text: str
    # Persisted to `chunks.chunk_metadata` (locator, section_path, table, ...).
    metadata: dict[str, Any] = field(default_factory=dict)


class Chunker(Protocol):
    def chunk(self, text: str) -> list[TextChunk]: ...
