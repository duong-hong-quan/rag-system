import json

from ragapp.evaluation.make_report import main, retrieval_md


def _ret():
    return {
        "meta": {"git": "abc", "dataset": "d.jsonl", "n_queries": 3, "k": 5, "seed": 13},
        "results": {
            "bm25": {"recall@5": "0.5 [0.3,0.7]", "mrr": "0.4", "latency_ms_p50": 1.0, "latency_ms_p95": 2.0},
            "hybrid": {
                "recall@5": "0.8", "mrr": "0.7", "latency_ms_p50": 3.0, "latency_ms_p95": 5.0,
                "recall@5_diff_vs_bm25": {"mean_diff_pp": 30.0, "ci": "[10,50]", "p_value": 0.01},
            },
        },
    }


def test_retrieval_table_has_every_arm_and_escapes_tex():
    md, tex = retrieval_md(_ret())
    assert "| bm25 |" in md and "+30.00" in md
    assert "hybrid" in tex and "\\%" in tex  # '95\% CI' header is escaped


def test_bundle_lists_missing_inputs_and_never_invents(tmp_path, monkeypatch):
    (tmp_path / "retrieval.json").write_text(json.dumps(_ret()))
    out = tmp_path / "bundle"
    monkeypatch.setattr("sys.argv", ["make_report", "--reports", str(tmp_path), "--out", str(out)])
    assert main() == 0
    md = (out / "report.md").read_text()
    assert "ragas.json" in md and "Not run" in md
    assert "Faithfulness" not in md
    assert (out / "results_tables.tex").read_text().startswith("% retrieval")
    assert "retrieval.json" in json.loads((out / "manifest.json").read_text())["files"]
