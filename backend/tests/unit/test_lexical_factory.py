from unittest.mock import MagicMock

from ragapp.core.config import Settings
from ragapp.modules.retrieval.bm25_retriever import BM25Retriever
from ragapp.modules.retrieval.lexical_bm25 import FullCorpusBM25Retriever
from ragapp.modules.retrieval.lexical_factory import build_lexical_retriever


def test_bm25_full_backend_builds_okapi_retriever() -> None:
    assert isinstance(build_lexical_retriever(MagicMock(), "bm25_full"), FullCorpusBM25Retriever)


def test_fts_backend_builds_postgres_retriever() -> None:
    assert isinstance(build_lexical_retriever(MagicMock(), "fts"), BM25Retriever)


def test_hybrid_lexical_defaults_to_true_bm25() -> None:
    assert Settings().hybrid_lexical == "bm25_full"
