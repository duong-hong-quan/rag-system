"""Retriever contract (deprecated import path).

The single definition lives in `ragapp.modules.retrieval.base`; re-exported so
legacy retrievers and the evaluation harness share the same ScoredPassage type.
"""

from ragapp.modules.retrieval.base import Retriever, ScoredPassage

__all__ = ["Retriever", "ScoredPassage"]
