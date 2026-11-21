"""Cohen's kappa for inter-rater agreement (proposal §evalmethod, target >= 0.6).
Two-rater case only, matching the proposal's annotation protocol (a third
annotator adjudicates disagreements rather than being folded into kappa)."""

from ragapp.evaluation.human_eval.rubric import RubricRating


def cohens_kappa_binary(a: dict, b: dict) -> float:
    """Cohen's kappa over two {item: bool} judgement maps (shared items only)."""
    shared = a.keys() & b.keys()
    if not shared:
        return 0.0
    n = len(shared)
    observed = sum(1 for k in shared if a[k] == b[k]) / n
    p_a = sum(bool(a[k]) for k in shared) / n
    p_b = sum(bool(b[k]) for k in shared) / n
    expected = p_a * p_b + (1 - p_a) * (1 - p_b)
    if expected == 1.0:
        return 1.0
    return (observed - expected) / (1 - expected)


def cohens_kappa(rater_a: list[RubricRating], rater_b: list[RubricRating]) -> float:
    """Both lists must cover the same `sample_id`s, one rating per rater per sample."""
    return cohens_kappa_binary(
        {r.sample_id: r.is_acceptable_or_better for r in rater_a},
        {r.sample_id: r.is_acceptable_or_better for r in rater_b},
    )
