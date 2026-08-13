# CI mini-corpus

A small, fixed corpus (currently one Markdown document) used by the CI smoke
run of the evaluation harness on every PR (proposal §devops), to catch
retrieval-quality regressions fast (<1 min) without depending on the full
labelled evaluation set or a live host corpus.

Keep this corpus deterministic and tiny -- it is a regression guard, not a
representative sample.
