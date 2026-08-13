"""Steps 2-4 of the labelled-eval-set protocol (proposal §evalmethod):
merge two independent annotators' relevance judgments, surface
disagreements for a third annotator to adjudicate, and finalize the held-out
`queries.jsonl` the harness (backend/src/ragapp/evaluation/harness.py) reads.

Pipeline (see docs/KNOWLEDGE_TREE.md for the full picture):

  1. (backend, needs DB) generate a candidate pool per query:
       cd backend && python -m ragapp.evaluation.dataset_builder generate-candidates \\
           --queries ../eval/datasets/queries_seed.jsonl \\
           --output ../eval/datasets/candidates.jsonl --retriever hybrid --top-k 20

  2. (human, manual) copy candidates.jsonl to annotator_a.jsonl and
     annotator_b.jsonl; each annotator independently fills in `"relevant"`
     (true/false) for every candidate, without seeing the other's file.

  3. (this file) merge the two annotator files, compute agreement/kappa,
     and write out the disputed pairs:
       python build_dataset.py merge \\
           --annotator-a annotator_a.jsonl --annotator-b annotator_b.jsonl \\
           --out-disagreements disagreements.jsonl

  4. (human, manual) a third annotator fills in `"adjudicated"` (true/false)
     for every row in disagreements.jsonl.

  5. (this file) finalize the held-out set:
       python build_dataset.py finalize \\
           --annotator-a annotator_a.jsonl --annotator-b annotator_b.jsonl \\
           --disagreements disagreements.jsonl --out queries.jsonl
"""

import argparse
import json
import sys
from pathlib import Path


def _load_jsonl(path: Path) -> list[dict]:
    rows = []
    with path.open() as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def _write_jsonl(path: Path, rows: list[dict]) -> None:
    with path.open("w") as f:
        for row in rows:
            f.write(json.dumps(row) + "\n")


def _judged_pairs(rows: list[dict]) -> dict[tuple[str, str], bool]:
    """(query, passage_id) -> relevant, across every query/candidate in an
    annotator file. Raises if any candidate was left unjudged."""
    pairs: dict[tuple[str, str], bool] = {}
    for row in rows:
        for candidate in row["candidates"]:
            if candidate["relevant"] is None:
                raise ValueError(
                    f"Unjudged candidate: query={row['query']!r} "
                    f"passage_id={candidate['passage_id']!r}"
                )
            pairs[(row["query"], candidate["passage_id"])] = candidate["relevant"]
    return pairs


def _cohens_kappa(a: dict[tuple, bool], b: dict[tuple, bool]) -> float:
    """Standard 2-rater Cohen's kappa over the pairs both annotators judged."""
    shared = a.keys() & b.keys()
    if not shared:
        return 0.0
    n = len(shared)
    observed = sum(1 for k in shared if a[k] == b[k]) / n
    p_a_true = sum(a[k] for k in shared) / n
    p_b_true = sum(b[k] for k in shared) / n
    expected = p_a_true * p_b_true + (1 - p_a_true) * (1 - p_b_true)
    if expected == 1.0:
        return 1.0
    return (observed - expected) / (1 - expected)


def _candidate_lookup(rows: list[dict]) -> dict[tuple[str, str], dict]:
    lookup = {}
    for row in rows:
        for candidate in row["candidates"]:
            lookup[(row["query"], candidate["passage_id"])] = {
                "query": row["query"],
                "access_tag": row.get("access_tag"),
                **candidate,
            }
    return lookup


def merge(annotator_a: Path, annotator_b: Path, out_disagreements: Path) -> None:
    rows_a, rows_b = _load_jsonl(annotator_a), _load_jsonl(annotator_b)
    judged_a, judged_b = _judged_pairs(rows_a), _judged_pairs(rows_b)

    if judged_a.keys() != judged_b.keys():
        only_a = judged_a.keys() - judged_b.keys()
        only_b = judged_b.keys() - judged_a.keys()
        raise ValueError(
            "Annotator files judged different (query, passage_id) pairs — did they come "
            f"from the same candidates.jsonl? only in A: {len(only_a)}, only in B: {len(only_b)}"
        )

    kappa = _cohens_kappa(judged_a, judged_b)
    lookup = _candidate_lookup(rows_a)

    agreed_relevant = [k for k in judged_a if judged_a[k] and judged_b[k]]
    agreed_irrelevant = [k for k in judged_a if not judged_a[k] and not judged_b[k]]
    disagreements = [k for k in judged_a if judged_a[k] != judged_b[k]]

    disagreement_rows = [
        {
            "query": lookup[k]["query"],
            "passage_id": k[1],
            "document_id": lookup[k]["document_id"],
            "text": lookup[k]["text"],
            "annotator_a": judged_a[k],
            "annotator_b": judged_b[k],
            "adjudicated": None,
        }
        for k in disagreements
    ]
    _write_jsonl(out_disagreements, disagreement_rows)

    print(f"judged pairs       = {len(judged_a)}")
    print(f"agreed relevant    = {len(agreed_relevant)}")
    print(f"agreed irrelevant  = {len(agreed_irrelevant)}")
    print(f"disagreements      = {len(disagreements)}  -> {out_disagreements}")
    print(f"cohen's kappa      = {kappa:.3f}  (target >= 0.6)")
    if disagreements:
        print(f"\nHave a third annotator fill in 'adjudicated' in {out_disagreements},")
        print("then run finalize.")


def finalize(
    annotator_a: Path, annotator_b: Path, disagreements: Path | None, out: Path
) -> None:
    rows_a, rows_b = _load_jsonl(annotator_a), _load_jsonl(annotator_b)
    judged_a, judged_b = _judged_pairs(rows_a), _judged_pairs(rows_b)
    lookup = _candidate_lookup(rows_a)

    relevant_pairs = {k for k in judged_a if judged_a[k] and judged_b[k]}

    if disagreements is not None and disagreements.exists():
        for row in _load_jsonl(disagreements):
            if row["adjudicated"] is None:
                raise ValueError(
                    f"Unresolved disagreement: query={row['query']!r} "
                    f"passage_id={row['passage_id']!r} — fill in 'adjudicated' first."
                )
            if row["adjudicated"]:
                relevant_pairs.add((row["query"], row["passage_id"]))

    by_query: dict[str, dict] = {}
    for query, passage_id in relevant_pairs:
        access_tag = lookup[(query, passage_id)]["access_tag"]
        entry = by_query.setdefault(
            query, {"query": query, "relevant_passage_ids": [], "access_tag": access_tag}
        )
        entry["relevant_passage_ids"].append(passage_id)

    final_rows = list(by_query.values())
    _write_jsonl(out, final_rows)

    total_pairs = sum(len(row["relevant_passage_ids"]) for row in final_rows)
    print(f"wrote {len(final_rows)} queries ({total_pairs} query-passage pairs) to {out}")
    if total_pairs < 100:
        print(f"warning: {total_pairs} < 100 target query-passage pairs (proposal §evalmethod)")


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    merge_parser = subparsers.add_parser(
        "merge", help="Merge two annotators, surface disagreements."
    )
    merge_parser.add_argument("--annotator-a", type=Path, required=True)
    merge_parser.add_argument("--annotator-b", type=Path, required=True)
    merge_parser.add_argument("--out-disagreements", type=Path, required=True)

    finalize_parser = subparsers.add_parser(
        "finalize", help="Write the final held-out queries.jsonl."
    )
    finalize_parser.add_argument("--annotator-a", type=Path, required=True)
    finalize_parser.add_argument("--annotator-b", type=Path, required=True)
    finalize_parser.add_argument("--disagreements", type=Path, default=None)
    finalize_parser.add_argument("--out", type=Path, required=True)

    args = parser.parse_args()
    try:
        if args.command == "merge":
            merge(args.annotator_a, args.annotator_b, args.out_disagreements)
        elif args.command == "finalize":
            finalize(args.annotator_a, args.annotator_b, args.disagreements, args.out)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
