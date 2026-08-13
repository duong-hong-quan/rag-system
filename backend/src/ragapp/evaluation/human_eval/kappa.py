"""Cohen's kappa for inter-rater agreement (proposal §evalmethod, target >= 0.6).
Two-rater case only, matching the proposal's annotation protocol (a third
annotator adjudicates disagreements rather than being folded into kappa)."""

from collections import Counter

from ragapp.evaluation.human_eval.rubric import RubricRating


def cohens_kappa(rater_a: list[RubricRating], rater_b: list[RubricRating]) -> float:
    """Both lists must cover the same `sample_id`s, one rating per rater per sample."""
    by_a = {r.sample_id: r.is_acceptable_or_better for r in rater_a}
    by_b = {r.sample_id: r.is_acceptable_or_better for r in rater_b}
    shared_ids = by_a.keys() & by_b.keys()
    if not shared_ids:
        return 0.0

    n = len(shared_ids)
    agreement_counts = Counter((by_a[sid], by_b[sid]) for sid in shared_ids)
    observed_agreement = (agreement_counts[(True, True)] + agreement_counts[(False, False)]) / n

    p_a_true = sum(by_a[sid] for sid in shared_ids) / n
    p_b_true = sum(by_b[sid] for sid in shared_ids) / n
    expected_agreement = p_a_true * p_b_true + (1 - p_a_true) * (1 - p_b_true)

    if expected_agreement == 1.0:
        return 1.0
    return (observed_agreement - expected_agreement) / (1 - expected_agreement)
