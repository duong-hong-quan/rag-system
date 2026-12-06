# Kế hoạch: tập test mới do tác giả tự viết

Mục đích: trả lời ba góp ý (câu hỏi do LLM soạn, dùng lại tập test, thay đổi post-hoc) bằng số đo mới.

## 1. Chốt hệ thống trước khi viết câu hỏi

- Dùng một commit cố định trên `origin/main` (đã bật `followup_context`). Ghi hash: ________
- Giữ nguyên τ = 0.51, k, trọng số, prompt, mô hình.
- Sau bước này không đổi gì cho đến khi báo cáo xong số đo.

## 2. Viết câu hỏi (tác giả hoặc đồng nghiệp, không dùng LLM)

| Loại | Số câu |
|---|---|
| lookup | 30 |
| aggregate | 8 |
| date | 4 |
| multiturn trả lời được | 10 |
| không trả lời được (gồm 3 multiturn) | 16 |
| **Tổng** | **68** |

- Viết từ tài liệu gốc; không mở `queries_silver.jsonl` và không hỏi thử hệ thống.
- Hỏi theo cách người dùng thật sẽ hỏi, tránh chép nguyên câu chữ của tài liệu.
- `ground_truth` do người viết tự soạn; `gold_evidence.text` chép nguyên văn từ tài liệu.
- Mẫu dòng: `eval/datasets/queries_author.template.jsonl`. Lưu bộ thật vào `eval/datasets/test_author.jsonl`.
- Commit file trước khi chạy để có mốc thời gian.

## 3. Kiểm tra (chạy trong `backend/`)

```bash
./.venv/bin/python -m ragapp.evaluation.ground_check verify --index index.json --dataset ../eval/datasets/test_author.jsonl
./.venv/bin/python -m ragapp.evaluation.resolve_gold --dataset ../eval/datasets/test_author.jsonl --out ../eval/datasets/test_author_resolved.jsonl --from-db
```

`index.json` tạo bằng `ground_check index --corpus <thư mục tài liệu> --out index.json`.

## 4. Chạy một lần, nhận mọi kết quả

- Truy hồi, từ chối trả lời, faithfulness, answer relevancy, context precision.
- Lưu ý: các nhánh truy hồi trong `run_experiments.py` chỉ dùng câu hỏi hiện tại, chưa áp dụng `followup_context`. Chỉ phần sinh câu trả lời truyền `history`. Cần bổ sung và thử trên dev **trước** khi chạy tập mới.

## 5. Viết lại report sau khi có số

- Chương thiết kế: mô tả hệ thống cuối, gồm bước chọn đoạn cho câu hỏi nối tiếp; một câu ghi bước này được thêm sau vòng đánh giá đầu.
- Chương đánh giá: số chính lấy từ tập mới; vòng đầu (silver, 194 câu) ghi là đánh giá phát triển.
- Threats to validity: gom về một mục, không nhắc lặp ở từng đoạn.
- Nguồn câu hỏi ghi đúng thực tế: tập phát triển do LLM soạn, tập test mới do người viết.
- Mục chỉnh sửa proposal: giữ.
