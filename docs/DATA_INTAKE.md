> Cập nhật 21/11/2026: corpus (5 tệp OPEN EX MOS) và bộ câu hỏi silver 194 dòng đã có, xem docs/DATASET.md. Quyền sử dụng corpus: công ty đã cho phép (xác nhận 21/11/2026). Còn thiếu: gán nhãn người (2 annotator). Ingest, resolve_gold và thí nghiệm retrieval đã chạy, xem `eval/results/phase3_2026-11-21/`.

# Phase 3 – Dữ liệu cần cung cấp

Công cụ đã sẵn sàng (`ragapp.evaluation.dataset_tools`, `dataset_builder`, `build_dataset.py`). Dưới đây là những gì cần từ bạn, theo thứ tự.

## A. Corpus (bắt buộc trước)
- Các tài liệu thật dùng để đánh giá (PDF/DOCX/XLSX/MD), ≥ 3 tài liệu khác nhau (để citation_eval không chỉ chạy trên 1 workbook). Đặt ngoài git (vd. `~/rag-corpus/`) hoặc cho mình đường dẫn.
- Cho biết: lĩnh vực thật (xây dựng hay tài liệu phần mềm/OpenProject), ngôn ngữ chính (VI/EN), số tài liệu, tổng số trang/chunk, mức nhạy cảm (`access_tag` từng tài liệu).
- Xác nhận quyền dùng/chia sẻ dữ liệu (công ty/dự án nào cho phép) — cần ghi trong luận văn (mục 3.6).

## B. Câu hỏi (file `eval/datasets/queries_seed.jsonl`)
Mỗi dòng một JSON; trường tối thiểu `query`. Càng đầy đủ càng bớt việc:

```json
{"query": "...", "qtype": "lookup", "source": "handwritten", "access_tag": "internal",
 "ground_truth": "câu trả lời chuẩn (nếu biết)", "history": []}
```
- `qtype`: `lookup` | `aggregate` | `date` | `multiturn` | `unanswerable` | `injection`
- `source`: `log` (câu hỏi người dùng thật, đã ẩn danh) | `handwritten` | `synthetic`
- `multiturn`: `history` = `[{"role":"user","content":"..."},{"role":"assistant","content":"..."}]`
- Mục tiêu: ≥ 150 dòng, ≥ 20% `unanswerable` (hỏi điều tài liệu không có), ≥ 15% `multiturn`, có cả `log` hoặc `handwritten` (không chỉ do LLM sinh).
- Nếu chưa có câu hỏi: gửi corpus, mình dùng `synthesize_queries` sinh bản nháp (silver) để bạn rà soát.

## C. Nhãn (cần người, không thay bằng LLM)
- 2 annotator độc lập (vd. bạn + 1 đồng nghiệp/giảng viên), 1 người phân xử bất đồng. Cho mình tên/vai trò (không bắt buộc tên thật) để ghi vào luận văn.
- Quy trình: `dataset_builder generate-candidates` → `annotator_a.jsonl` / `annotator_b.jsonl` điền `relevant` → `build_dataset.py merge` (ra kappa) → điền `adjudicated` → `finalize` → `dataset_tools attach-meta` → `validate` → `split`.

## D. Ẩn danh
- Nếu dữ liệu có tên người/dự án/email: tạo `blocklist.txt` (mỗi dòng một cụm cần che), chạy `dataset_tools anonymize`. File ánh xạ `anon_map.json` giữ ngoài repo.

## Cách nộp
Đặt file vào thư mục repo `eval/datasets/` (hoặc đính kèm vào chat). Không commit dữ liệu nhạy cảm; `eval/datasets/private/` và `*.map.json` nên nằm trong `.gitignore`.
