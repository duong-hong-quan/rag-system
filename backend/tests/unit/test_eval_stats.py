import pytest

from ragapp.evaluation.abstention import AbstentionExample, best_tau, evaluate_tau, sweep_tau
from ragapp.evaluation.human_eval.kappa import cohens_kappa_binary
from ragapp.evaluation.stats import bootstrap_ci, paired_bootstrap, percentile
from ragapp.modules.retrieval.base import ScoredPassage
from ragapp.modules.retrieval.fusion import reciprocal_rank_fusion


def test_bootstrap_ci_contains_mean_and_is_deterministic():
    vals = [0.0, 1.0] * 20
    a, b = bootstrap_ci(vals, seed=1), bootstrap_ci(vals, seed=1)
    assert a == b
    assert a.low <= a.mean <= a.high
    assert a.mean == pytest.approx(0.5)


def test_paired_bootstrap_detects_clear_improvement():
    baseline = [0.0] * 30 + [1.0] * 10
    system = [1.0] * 30 + [1.0] * 10
    res = paired_bootstrap(system, baseline)
    assert res.mean_diff == pytest.approx(0.75)
    assert res.ci.low > 0
    assert res.p_value < 0.05


def test_paired_bootstrap_requires_alignment():
    with pytest.raises(ValueError):
        paired_bootstrap([1.0], [1.0, 0.0])


def test_percentile_interpolates():
    assert percentile([1, 2, 3, 4, 5], 50) == 3
    assert percentile([], 95) == 0.0
    assert percentile([0, 10], 95) == pytest.approx(9.5)


def test_abstention_precision_recall():
    ex = [
        AbstentionExample(0.9, True),
        AbstentionExample(0.8, True),
        AbstentionExample(0.1, False),
        AbstentionExample(0.2, False),
        AbstentionExample(0.7, False),
    ]
    p = evaluate_tau(ex, 0.5)
    assert p.precision == 1.0
    assert p.recall == pytest.approx(2 / 3)
    assert p.answered_recall == 1.0
    assert best_tau(sweep_tau(ex)).answered_recall >= 0.9


def test_cohens_kappa_binary_perfect_and_chance():
    a = {1: True, 2: False, 3: True, 4: False}
    assert cohens_kappa_binary(a, dict(a)) == 1.0
    assert cohens_kappa_binary(a, {k: not v for k, v in a.items()}) == -1.0
    assert cohens_kappa_binary({}, {}) == 0.0


def _p(pid):
    return ScoredPassage(passage_id=pid, document_id="d", text="t", score=0.0, access_tag="public")


def test_weighted_rrf_prefers_heavier_list():
    a, b = [_p("a")], [_p("b")]
    fused = reciprocal_rank_fusion([a, b], weights=[1.0, 3.0])
    assert fused[0].passage_id == "b"
    with pytest.raises(ValueError):
        reciprocal_rank_fusion([a, b], weights=[1.0])
