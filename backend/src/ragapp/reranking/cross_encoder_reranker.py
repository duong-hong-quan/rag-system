"""Cross-encoder re-scoring of the fused candidate set to maximize top-k
precision (proposal §components). Framed as a precision-enhancement stage,
not a guarantee that stronger retrieval alone fixes downstream reasoning."""

import asyncio
from functools import lru_cache

from sentence_transformers import CrossEncoder
from torch.nn import Sigmoid

from ragapp.modules.retrieval.base import ScoredPassage

_DEFAULT_MODEL = "cross-encoder/ms-marco-MiniLM-L-6-v2"


@lru_cache
def _get_model(model_name: str, max_length: int | None) -> CrossEncoder:
    # Explicit sigmoid: some checkpoints default to raw logits, and the guardrail expects probabilities.
    return CrossEncoder(model_name, max_length=max_length, activation_fn=Sigmoid())


class CrossEncoderReranker:
    """Re-scores the first `max_candidates` fused passages; the remainder keeps fusion order
    after them, so recall beyond the re-ranked head is not lost and cost stays bounded."""

    def __init__(
        self,
        model_name: str = _DEFAULT_MODEL,
        max_candidates: int | None = None,
        max_length: int | None = 512,
    ) -> None:
        self._model = _get_model(model_name, max_length)
        self._max_candidates = max_candidates

    async def rerank(
        self, query: str, candidates: list[ScoredPassage], top_k: int
    ) -> list[ScoredPassage]:
        if not candidates:
            return []
        n = len(candidates) if self._max_candidates is None else self._max_candidates
        head, tail = candidates[:n], candidates[n:]
        pairs = [(query, c.text) for c in head]
        scores = await asyncio.to_thread(self._model.predict, pairs)  # type: ignore[arg-type]
        ranked = sorted(zip(head, scores, strict=True), key=lambda cs: cs[1], reverse=True)
        rescored = [
            ScoredPassage(
                passage_id=c.passage_id,
                document_id=c.document_id,
                text=c.text,
                score=float(score),
                access_tag=c.access_tag,
                metadata=c.metadata,
                source_retriever="cross_encoder",
            )
            for c, score in ranked
        ]
        return (rescored + tail)[:top_k]
