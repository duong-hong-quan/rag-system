import csv

from ragapp.evaluation.human_eval.sampler import load_ratings, make_blind_sheet, summarize_ratings


def _rows():
    return [
        {"ablation": arm, "query": f"q{i}", "answer": f"{arm}-{i}", "contexts": ["c"]}
        for i in range(10)
        for arm in ("full_pipeline", "bm25_only")
    ]


def test_blind_sheet_hides_arm_and_is_reproducible():
    sheet, key = make_blind_sheet(_rows(), n_queries=4, seed=3)
    assert len(sheet) == 8 and len(key) == 8
    assert all(set(r) == {"sample_id", "query", "answer", "citation_snippets"} for r in sheet)
    sheet2, key2 = make_blind_sheet(_rows(), n_queries=4, seed=3)
    assert sheet == sheet2 and key == key2


def test_summary_per_arm_and_kappa(tmp_path):
    sheet, key = make_blind_sheet(_rows(), n_queries=5, seed=1)
    path = tmp_path / "ratings.csv"
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["sample_id", "reviewer_id", "correctness", "citation_support", "helpfulness"])
        for rev in ("r1", "r2"):
            for r in sheet:
                good = key[r["sample_id"]] == "full_pipeline"
                w.writerow([r["sample_id"], rev, int(good), int(good), 4 if good else 2])
    out = summarize_ratings(load_ratings(path), key)
    assert out["reviewers"] == 2
    assert out["pairwise_kappa"]["r1~r2"] == 1.0
    assert out["per_arm"]["full_pipeline"]["acceptance"].startswith("1.000")
    assert out["per_arm"]["bm25_only"]["acceptance"].startswith("0.000")
