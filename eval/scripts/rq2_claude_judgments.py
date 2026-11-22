"""RQ2 scores with Claude Opus 5.5 as the LLM judge, following the RAGAs metric definitions.

Answers: the first 20 test questions answered by the full pipeline with gemini-3-flash-preview
(eval/reports/phase3_2026-11-21/test_answers_gemini.jsonl rows 0-19; row 13 abstained), i.e. the
answers produced before the free-tier quota forced model fallback.

Faithfulness (RAGAs): the judge splits each answer into factual claims (framing sentences and
headings are not claims) and decides for each claim whether the 15 passages the generator
received support it; score = supported / claims. Unclear cases were scored unsupported.
eval/scripts/claim_evidence.py retrieved the best-matching context sentence and flagged
verbatim tokens for every claim.

Answer relevancy (RAGAs): the judge writes 3 questions that the answer answers; the score is the
mean cosine similarity between their bge-m3 embeddings and the original question's.

Run inside the backend container:
    python eval/scripts/rq2_claude_judgments.py /tmp/eval/reports/test_answers_gemini.jsonl out.json
"""

import json
import sys

# row -> (supported claims, total claims, short note on unsupported claims)
FAITHFULNESS = {
    0: (12, 12, ""),
    1: (12, 12, ""),
    2: (11, 11, ""),
    3: (5, 5, ""),
    4: (5, 7, "'shown in the delivery-address field No.10' and 'editable after auto-fill' not in context"),
    5: (2, 2, ""),
    6: (13, 13, ""),
    7: (4, 5, "'SCREEN-008 item 3 opens the history tab' contradicts the context (item 3 opens 発注先・納品情報)"),
    8: (2, 3, "'added to the automatically displayed status list' not in context"),
    9: (5, 5, ""),
    10: (1, 1, ""),
    11: (1, 1, ""),
    12: (4, 4, ""),
    14: (5, 5, ""),
    15: (5, 5, ""),
    16: (3, 3, ""),
    17: (8, 8, ""),
    18: (5, 5, ""),
    19: (3, 3, ""),
}

GENERATED_QUESTIONS = {
    0: ["Quy trình migration database trên môi trường production gồm những bước nào?",
        "Cần làm gì trước khi chạy sql-migrate trên production?",
        "Làm sao tạo và chạy file migration bằng sql-migrate khi release?"],
    1: ["Giới hạn số lượng và dung lượng file đính kèm của mỗi order là bao nhiêu?",
        "Có những quy định gì khi upload và xóa file đính kèm cho order?",
        "Hệ thống cho phép upload file đính kèm order theo những định dạng và cách nào?"],
    2: ["Dropdown tình trạng ở SCREEN-004 có những trạng thái order nào?",
        "Các lựa chọn trạng thái trong mục 状況 của màn hình quản lý order là gì?",
        "Màn hình SCREEN-004 cho lọc order theo những trạng thái nào?"],
    3: ["Mục 表示件数 cho phép chọn hiển thị bao nhiêu kết quả?",
        "Số kết quả hiển thị trên một trang có những lựa chọn nào và mặc định là bao nhiêu?",
        "Các màn hình quản lý cho chọn hiển thị 20, 50 hay 100 kết quả không?"],
    4: ["Dropdown địa điểm nộp hàng ở SCREEN-008 có những lựa chọn nào?",
        "Ý nghĩa của các lựa chọn 物件住所, 施主住所, 自社住所, その他 là gì?",
        "Địa chỉ nộp hàng được chọn như thế nào trong thông tin khách hàng・nộp hàng?"],
    5: ["Những thư mục nào trong source code backend không còn được sử dụng?",
        "Thư mục Cron và SQL trong backend chứa gì và còn dùng không?",
        "Cấu trúc source code backend có thư mục nào đã ngừng sử dụng?"],
    6: ["Những bài học rút ra sau khi tối ưu hiệu năng API order là gì?",
        "Kinh nghiệm tối ưu truy vấn SQL và code rút ra từ báo cáo hiệu năng là gì?",
        "Cần lưu ý gì khi tối ưu hiệu năng hệ thống MOS?"],
    7: ["Những màn hình nào có tab hoặc nút 編集・コメント履歴?",
        "Tab lịch sử thay đổi và comment xuất hiện ở các màn hình nào?",
        "Màn hình nào cho mở tab lịch sử chỉnh sửa - comment?"],
    8: ["Ngày 2024-05-22 mục No.16 của SCREEN-004 được bổ sung trạng thái gì?",
        "Trạng thái 納期回答待ち（調整中） được thêm vào khi nào và ở đâu?",
        "Cập nhật spec ngày 22/05/2024 cho SCREEN-04 No.16 là gì?"],
    9: ["Ngày 2024-05-16 mục No.3 của SCREEN-016 thay đổi như thế nào?",
        "Nút No.3 ở SCREEN-016 được đổi từ nội dung gì sang nội dung gì?",
        "Chức năng 受注内容を受付済みとする ở SCREEN-016 hoạt động thế nào?"],
    10: ["Báo cáo tối ưu hiệu năng API order có ngày báo cáo là ngày nào?",
         "Báo cáo về API orders-by-group/v2 được lập ngày nào?",
         "Ngày báo cáo của báo cáo tối ưu performance order là gì?"],
    11: ["SCREEN-004 quản lý order được tạo vào ngày nào?",
         "Ngày tạo màn hình 発注管理1-1 là ngày nào?",
         "Màn hình quản lý order 1-1 được tạo khi nào?"],
    12: ["Dung lượng sử dụng được tính theo đơn vị nào?",
         "Tổng dung lượng và dung lượng đã sử dụng được lấy từ đâu?",
         "Dung lượng sử dụng hiển thị theo định dạng nào?"],
    14: ["Những ai được phép đăng nhập vào hệ thống?",
         "Điều kiện quyền để đăng nhập và truy cập hệ thống là gì?",
         "Nhân viên common, supervisor và NPP được truy cập hệ thống như thế nào?"],
    15: ["Mỗi order được đính kèm tối đa bao nhiêu file?",
         "Giới hạn số lượng và dung lượng file đính kèm của order là gì?",
         "Quy định về file đính kèm cho mỗi đơn hàng như thế nào?"],
    16: ["Ai cập nhật thông tin và trạng thái đơn hàng gửi NPP ngoài hệ thống?",
         "Đơn hàng cho nhà phân phối ngoài hệ thống được cập nhật như thế nào?",
         "NPP ngoài hệ thống có tự cập nhật trạng thái đơn hàng không?"],
    17: ["Tìm kiếm nâng cao lấy dữ liệu người phụ trách từ bảng nào?",
         "Bảng property_responsible_staffs được dùng để tìm những người phụ trách nào?",
         "Dữ liệu nhân viên phụ trách và người cập nhật trong tìm kiếm nâng cao lấy từ đâu?"],
    18: ["API nào bị chậm trong báo cáo tối ưu hiệu năng?",
         "Báo cáo hiệu năng xác định API orders-by-group/v2 chậm vì sao?",
         "Hàm nào gây nghẽn nhiều nhất trong API order bị chậm?"],
    19: ["Tên khách hàng katakana hiển thị ở đâu trên màn hình chi tiết khách hàng?",
         "Trên SCREEN-015, tên katakana được hiển thị ở vị trí nào?",
         "Màn hình chi tiết khách hàng hiển thị tên khách hàng katakana như thế nào?"],
}


def main(answers_path: str, out_path: str) -> None:
    import numpy as np

    from ragapp.embedding.sbert_embedder import get_embedder
    from ragapp.evaluation.stats import bootstrap_ci

    with open(answers_path, encoding="utf-8") as fh:
        rows = [json.loads(line) for line in fh if line.strip()]
    emb = get_embedder()
    per_row = []
    for i in range(20):
        r = rows[i]
        if r["abstained"]:
            per_row.append({"row": i, "qtype": r["qtype"], "abstained": True})
            continue
        sup, tot, note = FAITHFULNESS[i]
        q = np.asarray(emb.embed_query(r["query"]))
        gen = np.asarray(emb.embed_documents(GENERATED_QUESTIONS[i]))
        relevancy = float(np.mean(gen @ q))  # vectors are L2-normalised
        per_row.append({"row": i, "qtype": r["qtype"], "abstained": False, "claims": tot, "supported": sup,
                        "faithfulness": round(sup / tot, 4), "answer_relevancy": round(relevancy, 4),
                        "unsupported_note": note})
    scored = [p for p in per_row if not p["abstained"]]
    faith = [p["faithfulness"] for p in scored]
    rel = [p["answer_relevancy"] for p in scored]
    report = {
        "judge": "Claude Opus 5.5 (LLM-as-judge, RAGAs metric definitions)",
        "generator": "gemini-3-flash-preview",
        "answers": "test split rows 0-19, full pipeline (bge-reranker, tau 0.51)",
        "embeddings_for_relevancy": "BAAI/bge-m3",
        "n_questions": 20, "n_abstained": 20 - len(scored), "n_scored": len(scored),
        "claims_total": sum(p["claims"] for p in scored), "claims_supported": sum(p["supported"] for p in scored),
        "faithfulness_mean_ci": bootstrap_ci(faith).fmt(),
        "faithfulness_claim_level": round(sum(p["supported"] for p in scored) / sum(p["claims"] for p in scored), 4),
        "answers_fully_faithful": sum(1 for f in faith if f == 1.0),
        "answer_relevancy_mean_ci": bootstrap_ci(rel).fmt(),
        "rows": per_row,
    }
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=1)
    print(json.dumps({k: v for k, v in report.items() if k != "rows"}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
