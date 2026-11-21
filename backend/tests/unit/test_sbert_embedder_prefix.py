from unittest.mock import MagicMock

import numpy as np
import pytest

from ragapp.core.config import get_settings
from ragapp.embedding import sbert_embedder


@pytest.fixture
def fake_model(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    model = MagicMock()
    model.encode.side_effect = lambda x, **_: (
        np.zeros(3) if isinstance(x, str) else np.zeros((len(x), 3))
    )
    monkeypatch.setattr(sbert_embedder, "SentenceTransformer", lambda _name: model)
    monkeypatch.setenv("RAGAPP_EMBEDDING_QUERY_PREFIX", "query: ")
    monkeypatch.setenv("RAGAPP_EMBEDDING_PASSAGE_PREFIX", "passage: ")
    get_settings.cache_clear()
    yield model
    get_settings.cache_clear()


def test_prefixes_are_applied_to_queries_and_passages(fake_model: MagicMock) -> None:
    emb = sbert_embedder.SBERTEmbedder("fake-model")
    emb.embed_query("unique probe question")
    emb.embed_documents(["chunk a", "chunk b"])
    assert fake_model.encode.call_args_list[0].args[0] == "query: unique probe question"
    assert fake_model.encode.call_args_list[1].args[0] == ["passage: chunk a", "passage: chunk b"]
