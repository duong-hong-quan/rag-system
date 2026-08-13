"""Cross-encoder re-scoring of the fused candidate set to maximize top-k
precision (proposal §components). Framed as a precision-enhancement stage,
not a guarantee that stronger retrieval alone fixes downstream reasoning."""

from functools import lru_cache

from sentence_transformers import CrossEncoder

from ragapp.retrieval.base import ScoredPassage

_DEFAULT_MODEL = "cross-encoder/ms-marco-MiniLM-L-6-v2"


@lru_cache
def _get_model(model_name: str) -> CrossEncoder:
    return CrossEncoder(model_name)


class CrossEncoderReranker:
    def __init__(self, model_name: str = _DEFAULT_MODEL) -> None:
        self._model = _get_model(model_name)

    async def rerank(
        self, query: str, candidates: list[ScoredPassage], top_k: int
    ) -> list[ScoredPassage]:
        if not candidates:
            return []
        pairs = [(query, c.text) for c in candidates]
        # sentence-transformers' predict() stub models a broader multimodal
        # input union than the plain (str, str) pairs this call always sends.
        scores = self._model.predict(pairs)  # type: ignore[arg-type]
        ranked = sorted(zip(candidates, scores, strict=True), key=lambda cs: cs[1], reverse=True)
        return [
            ScoredPassage(
                passage_id=c.passage_id,
                document_id=c.document_id,
                text=c.text,
                score=float(score),
                access_tag=c.access_tag,
                metadata=c.metadata,
                source_retriever="cross_encoder",
            )
            for c, score in ranked[:top_k]
        ]
