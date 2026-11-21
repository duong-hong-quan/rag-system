"""Statistics for experiment reporting: bootstrap confidence intervals and a
paired bootstrap test, so every system comparison carries uncertainty
(proposal §evalmethod: report +10pp over BM25 with a CI, not a point value)."""

import random
from dataclasses import dataclass


@dataclass(frozen=True)
class CI:
    mean: float
    low: float
    high: float

    def fmt(self) -> str:
        return f"{self.mean:.3f} [{self.low:.3f}, {self.high:.3f}]"


def _mean(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0


def bootstrap_ci(
    values: list[float], n_resamples: int = 1000, alpha: float = 0.05, seed: int = 13
) -> CI:
    """Percentile bootstrap CI of the mean over per-query scores."""
    if not values:
        return CI(0.0, 0.0, 0.0)
    rng = random.Random(seed)
    n = len(values)
    means = sorted(_mean([values[rng.randrange(n)] for _ in range(n)]) for _ in range(n_resamples))
    lo = means[int((alpha / 2) * n_resamples)]
    hi = means[min(n_resamples - 1, int((1 - alpha / 2) * n_resamples))]
    return CI(_mean(values), lo, hi)


@dataclass(frozen=True)
class PairedResult:
    mean_diff: float
    ci: CI
    p_value: float  # two-sided, share of resamples where the sign of the diff flips


def paired_bootstrap(
    system: list[float], baseline: list[float], n_resamples: int = 1000, seed: int = 13
) -> PairedResult:
    """Paired bootstrap on per-query differences (system - baseline). Both lists
    must be aligned per query."""
    if len(system) != len(baseline):
        raise ValueError("system and baseline must be aligned per query")
    diffs = [s - b for s, b in zip(system, baseline, strict=True)]
    ci = bootstrap_ci(diffs, n_resamples=n_resamples, seed=seed)
    if not diffs:
        return PairedResult(0.0, ci, 1.0)
    rng = random.Random(seed + 1)
    n = len(diffs)
    observed = _mean(diffs)
    opposite = 0
    for _ in range(n_resamples):
        m = _mean([diffs[rng.randrange(n)] for _ in range(n)])
        if (observed >= 0 and m <= 0) or (observed < 0 and m >= 0):
            opposite += 1
    p = min(1.0, 2 * opposite / n_resamples)
    return PairedResult(observed, ci, p)


def percentile(values: list[float], q: float) -> float:
    """Linear-interpolated percentile, q in [0, 100] (for P50/P95/P99 latency)."""
    if not values:
        return 0.0
    xs = sorted(values)
    pos = (len(xs) - 1) * q / 100.0
    lo, hi = int(pos), min(int(pos) + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo)
