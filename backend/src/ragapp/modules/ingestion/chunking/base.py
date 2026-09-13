from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class TextChunk:
    index: int
    text: str


class Chunker(Protocol):
    def chunk(self, text: str) -> list[TextChunk]: ...
