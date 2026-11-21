from ragapp.evaluation.dataset_tools import (
    anonymize_rows,
    attach_meta,
    norm_query,
    stratified_split,
    validate_rows,
)


def _row(q, qt="lookup", ans=True, gold=("p1",), **kw):
    return {
        "query": q,
        "qtype": qt,
        "answerable": ans,
        "relevant_passage_ids": list(gold) if ans else [],
        "ground_truth": "x" if ans else None,
        **kw,
    }


def test_validate_flags_inconsistencies():
    rows = [
        _row("a"),
        _row("a"),  # duplicate
        _row("b", qt="unanswerable", ans=True),
        _row("c", ans=True, gold=()),
        _row("d", qt="multiturn"),  # no history
        _row("e", qt="bogus"),
    ]
    errors, _, _ = validate_rows(rows)
    text = "\n".join(errors)
    assert "duplicate" in text
    assert "qtype unanswerable but answerable=true" in text
    assert "answerable but no relevant_passage_ids" in text
    assert "multiturn needs" in text
    assert "qtype 'bogus'" in text


def test_validate_clean_and_composition_warnings():
    rows = [_row(f"q{i}") for i in range(8)] + [_row("u", qt="unanswerable", ans=False)]
    errors, warnings, comp = validate_rows(rows, min_n=5)
    assert errors == []
    assert comp["n"] == 9 and comp["unanswerable_frac"] < 0.2
    assert any("unanswerable" in w for w in warnings)
    assert any("multiturn" in w for w in warnings)


def test_split_is_deterministic_stratified_and_leak_free():
    rows = [_row(f"lookup {i}") for i in range(20)]
    rows += [_row(f"unans {i}", qt="unanswerable", ans=False) for i in range(10)]
    rows.append(_row("Lookup 0 "))  # same normalised query as an existing one
    d1, t1 = stratified_split(rows, 0.4, seed=7)
    d2, t2 = stratified_split(rows, 0.4, seed=7)
    assert d1 == d2 and t1 == t2
    assert len(d1) + len(t1) == len(rows)
    assert {norm_query(r["query"]) for r in d1}.isdisjoint({norm_query(r["query"]) for r in t1})
    assert any(r["qtype"] == "unanswerable" for r in t1)
    assert all(r["split"] == "test" for r in t1)


def test_anonymize_replaces_pii_and_blocklist_consistently():
    rows = [
        {"query": "Email nguyen@acme.vn or call 0912 345 678 about Project Falcon", "history": []},
        {"query": "project falcon status? see https://intra.acme.vn/x"},
    ]
    out, mp = anonymize_rows(rows, ["Project Falcon"])
    q0, q1 = out[0]["query"], out[1]["query"]
    assert "acme" not in q0 and "0912" not in q0 and "Falcon" not in q0
    assert "[TERM_1]" in q0 and "[TERM_1]" in q1
    assert "intra.acme.vn" not in q1
    assert "nguyen@acme.vn" in mp


def test_attach_meta_restores_fields():
    final = [{"query": "Q1", "relevant_passage_ids": ["p"], "access_tag": "public"},
             {"query": "Q2", "relevant_passage_ids": [], "access_tag": "public"}]
    seed = [{"query": "q1", "qtype": "date", "ground_truth": "gt", "source": "log"}]
    out = attach_meta(final, seed)
    assert out[0]["qtype"] == "date" and out[0]["ground_truth"] == "gt" and out[0]["answerable"] is True
    assert out[1]["answerable"] is False and out[1]["qtype"] == "unanswerable"


def test_validate_unresolved_gold_is_warning_until_required():
    rows = [{**_row("q1", gold=()), "gold_evidence": [{"source": "s", "text": "t"}]}]
    errors, warnings, _ = validate_rows(rows, min_n=1)
    assert errors == [] and any("unresolved" in w for w in warnings)
    errors, _, _ = validate_rows(rows, min_n=1, require_resolved=True)
    assert any("no relevant_passage_ids" in e for e in errors)
