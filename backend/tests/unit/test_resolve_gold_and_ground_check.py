from ragapp.evaluation.ground_check import norm, verify
from ragapp.evaluation.resolve_gold import resolve_rows


def test_verify_catches_missing_and_inconsistent_evidence():
    idx = {"spec::S1": ["Tối đa 3 file cho mỗi order"], "handoff": ["Database: Mysql"]}
    rows = [
        {"query": "a", "answerable": True, "gold_evidence": [{"source": "spec::S1", "text": "tối đa 3 file"}]},
        {"query": "b", "answerable": True, "gold_evidence": [{"source": "spec::S1", "text": "Tối đa 3 file cho mỗi order"}]},
        {"query": "c", "answerable": True, "gold_evidence": []},
        {"query": "d", "answerable": False, "gold_evidence": [], "must_not_match": ["mysql"]},
        {"query": "e", "answerable": True, "gold_evidence": [{"source": "nope", "text": "x"}]},
    ]
    errs = verify(idx, rows)
    assert any("row 1" in e and "not found" in e for e in errs)  # case-sensitive match
    assert not any("row 2" in e for e in errs)
    assert any("row 3" in e for e in errs)
    assert any("row 4" in e and "mysql" in e for e in errs)
    assert any("row 5" in e and "unknown source" in e for e in errs)
    assert norm("a \n b") == "a b"


def test_resolve_prefers_sheet_and_flags_unresolved():
    chunks = [
        {"id": "c1", "filename": "x/[OPEN EX MOS] Spec.xlsx", "text": "Max 255 ký tự", "metadata": {"sheet": "SCREEN-007"}},
        {"id": "c2", "filename": "[OPEN EX MOS] Spec.xlsx", "text": "Max 255 ký tự", "metadata": {"sheet": "SCREEN-008"}},
        {"id": "c3", "filename": "other.docx", "text": "Max 255 ký tự", "metadata": {}},
    ]
    rows = [
        {"query": "q1", "answerable": True, "gold_evidence": [{"source": "spec::SCREEN-007", "text": "Max 255 ký tự"}]},
        {"query": "q2", "answerable": True, "gold_evidence": [{"source": "spec::SCREEN-007", "text": "không có"}]},
        {"query": "q3", "answerable": False, "gold_evidence": []},
    ]
    out, rep = resolve_rows(rows, chunks)
    assert out[0]["relevant_passage_ids"] == ["c1"]
    assert out[1]["relevant_passage_ids"] == [] and out[1]["resolution"] == "unresolved"
    assert out[2]["relevant_passage_ids"] == []
    assert rep["rows_unresolved"] == 1
