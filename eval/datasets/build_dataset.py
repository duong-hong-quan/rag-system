"""Scaffolding for the real labelled-set construction protocol (proposal
§evalmethod): sample real queries against the host corpus, have two
independent annotators mark relevant passages per query, resolve
disagreements with a third annotator, target >=100 query-passage pairs.

Not runnable yet -- there is no host corpus or annotation tooling wired up.
`queries.jsonl` in this directory is a hand-written placeholder (2 pairs)
that exercises the harness end-to-end against `StubRetriever`, per the
implementation plan's "seed ~10-20 synthetic pairs to unblock harness dev"
step. Replace this file's logic once annotator tooling and corpus access are
decided (see plan §5, "Corpus availability").
"""

raise NotImplementedError(
    "Real labelled-set construction requires host-corpus access and an "
    "annotation tool -- not decided yet. See eval/datasets/queries.jsonl "
    "for the current placeholder set."
)
