"""Builds the grounded-generation prompt from the query and retrieved passages.
Each passage is given an explicit numeric marker so `citation_mapper` can
recover a str->source mapping from the model's inline citation output."""

from ragapp.retrieval.base import ScoredPassage

_SYSTEM_INSTRUCTIONS = (
    "Answer the question using ONLY the numbered source passages below. "
    "Cite every claim inline as [n], matching the passage number. "
    "If the passages do not contain enough information to answer, say so explicitly."
)


def build_prompt(query: str, passages: list[ScoredPassage]) -> str:
    sources_block = "\n\n".join(
        f"[{i}] {passage.text}" for i, passage in enumerate(passages, start=1)
    )
    return f"{_SYSTEM_INSTRUCTIONS}\n\nSources:\n{sources_block}\n\nQuestion: {query}\n\nAnswer:"
