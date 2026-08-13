"""Blind human-evaluation rubric (proposal §evalmethod, O5/RQ2: >=5 reviewers,
>=50 answers, correctness/citation-support/helpfulness, target >=85%
"acceptable or better"). Reviewers must not see which pipeline config
produced an answer -- `pipeline_config` is intentionally omitted from
whatever is shown to them, only carried alongside the rating for analysis.
"""

from dataclasses import dataclass
from typing import Literal

Helpfulness = Literal[1, 2, 3, 4, 5]


@dataclass(frozen=True)
class BlindAnswerSample:
    sample_id: str
    query: str
    answer: str
    citation_snippets: list[str]
    pipeline_config: str  # hidden from the reviewer, kept for analysis only


@dataclass(frozen=True)
class RubricRating:
    sample_id: str
    reviewer_id: str
    correctness: bool
    citation_support: bool
    helpfulness: Helpfulness

    @property
    def is_acceptable_or_better(self) -> bool:
        return self.correctness and self.citation_support and self.helpfulness >= 3


def acceptance_rate(ratings: list[RubricRating]) -> float:
    if not ratings:
        return 0.0
    return sum(r.is_acceptable_or_better for r in ratings) / len(ratings)
