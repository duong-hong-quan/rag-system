"""Builds the grounded-generation prompt from the query and retrieved passages.
Each passage is given an explicit numeric marker so citation_mapper can
recover a str->source mapping from the model's inline citation output."""

from ragapp.modules.retrieval.base import ScoredPassage

_SYSTEM_INSTRUCTIONS = (
    "You are an AI assistant answering questions based on the provided internal documents.\n"
    "IMPORTANT INSTRUCTIONS:\n"
    "1. Answer the question clearly, completely, and coherently using Markdown formatting (headings, bullet points, bold text).\n"
    "2. Use ONLY information contained in the numbered source passages [n] below. Cite sources as [n] immediately after the relevant sentence or statement.\n"
    "3. Ensure the answer is complete and not truncated midway.\n"
    "4. If the provided sources do not contain enough information to answer the question, state clearly that you do not have enough information."
)


def build_prompt(query: str, passages: list[ScoredPassage]) -> str:
    sources_block = "\n\n".join(
        f"[{i}] {passage.text}" for i, passage in enumerate(passages, start=1)
    )
    return f"{_SYSTEM_INSTRUCTIONS}\n\nSources:\n{sources_block}\n\nQuestion: {query}\n\nAnswer:"
