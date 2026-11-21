import asyncio

import pytest

from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.reranking import cross_encoder_reranker as ce


class _FakeModel:
    def __init__(self) -> None:
        self.pairs: list[tuple[str, str]] = []

    def predict(self, pairs):
        self.pairs = list(pairs)
        # Higher score for later passages, so the head order is reversed.
        return [float(i) for i in range(len(pairs))]


def _p(i: int) -> ScoredPassage:
    return ScoredPassage(passage_id=f"p{i}", document_id="d", text=f"t{i}", score=1.0 / (i + 1), access_tag="public")


@pytest.fixture
def model(monkeypatch: pytest.MonkeyPatch) -> _FakeModel:
    fake = _FakeModel()
    monkeypatch.setattr(ce, "_get_model", lambda name, max_length: fake)
    return fake


def test_only_head_is_rescored_and_tail_keeps_fusion_order(model: _FakeModel) -> None:
    reranker = ce.CrossEncoderReranker("fake", max_candidates=3)
    out = asyncio.run(reranker.rerank("q", [_p(i) for i in range(6)], top_k=6))
    assert len(model.pairs) == 3
    assert [p.passage_id for p in out] == ["p2", "p1", "p0", "p3", "p4", "p5"]
    assert {p.source_retriever for p in out[:3]} == {"cross_encoder"}


def test_top_k_truncates_after_merging(model: _FakeModel) -> None:
    reranker = ce.CrossEncoderReranker("fake", max_candidates=2)
    out = asyncio.run(reranker.rerank("q", [_p(i) for i in range(5)], top_k=3))
    assert [p.passage_id for p in out] == ["p1", "p0", "p2"]


def test_no_limit_rescores_everything(model: _FakeModel) -> None:
    reranker = ce.CrossEncoderReranker("fake")
    asyncio.run(reranker.rerank("q", [_p(i) for i in range(4)], top_k=4))
    assert len(model.pairs) == 4
