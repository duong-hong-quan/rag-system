# Bộ dữ liệu đánh giá – OpenEX Material Order System

Có hai bộ câu hỏi:
- **Bộ held-out do tác giả viết** (`test_author.jsonl`, 68 câu): dùng cho kết quả chính của luận văn; 68 câu trả lời của hệ thống được một người chấm (không phải tác giả câu hỏi).
- **Bộ silver** (`queries_silver.jsonl`, 194 câu; LLM soạn, kiểm chứng bằng máy): chỉ dùng trong giai đoạn phát triển và tinh chỉnh. Không được gọi là "expert-annotated" hay báo kappa cho bộ này.

## Corpus (không commit nội dung; xem `eval/datasets/corpus_manifest.json`)
| Khóa | Tài liệu | Đơn vị | Ký tự văn bản | access_tag |
|---|---|---|---|---|
| spec | Spec Excel "OPEN EX: Material Order System" (màn hình SCREEN-000…020, Update, Cover, TOC…) | 27 sheet | ~68.0k | internal |
| handoff | Tài liệu bàn giao backend MOS (.docx) | 1 | ~8.7k | confidential |
| perfxlsx | Báo cáo tối ưu performance order (.xlsx, 2 sheet) | 2 | ~5.0k | internal |
| perfdoc | Báo cáo tối ưu API order (.docx) | 1 | ~1.7k | internal |
| secevid | Evidence security risk (.docx, chủ yếu ảnh chụp) | 1 | ~0.25k | confidential |

Tổng khoảng 84k ký tự, 5 tệp, 32 đơn vị (sheet/tài liệu). 8 video bằng chứng bug không đưa vào (không có văn bản). Ngôn ngữ: tiếng Việt xen tiếng Nhật (nhãn UI), tiếng Anh kỹ thuật. Quy mô nhỏ: kết quả chỉ có giá trị cho corpus này, không khái quát hóa sang "doanh nghiệp xây dựng".
`secevid` gần như chỉ có ảnh: văn bản trích được rất ít; câu hỏi về nội dung ảnh được xếp vào không trả lời được.

## Bộ kiểm thử held-out do tác giả viết (`eval/datasets/test_author.jsonl`, 68 dòng)
Bộ dùng cho kết quả chính của luận văn (Chương 4). Câu hỏi viết tay (`source: handwritten`), nhãn được commit trước mọi lần chạy hệ thống (commit `364b369`), không dùng cho bất kỳ quyết định thiết kế nào.

| Loại | Số dòng |
|---|---|
| lookup | 30 |
| aggregate | 8 |
| date | 4 |
| multiturn (có `history`) | 10 |
| unanswerable | 16 |

52 câu trả lời được, 16 câu không trả lời được. `test_author_resolved.jsonl` là cùng bộ với `relevant_passage_ids` đã ánh xạ sang chunk id. Kết quả (chỉ số, không có văn bản corpus): `eval/results/author_test_2026-12-06/` — xem [README](../eval/results/author_test_2026-12-06/README.md).
Liên kết: <https://github.com/duong-hong-quan/rag-system/tree/main/eval/datasets>

## Bộ câu hỏi silver (`eval/datasets/queries_silver.jsonl`, 194 dòng; chỉ dùng cho phát triển)
| Loại | Số dòng |
|---|---|
| lookup | 95 |
| aggregate | 21 |
| date (Update/ngày tạo) | 10 |
| multiturn (có `history`) | 31 (trong đó 4 không trả lời được) |
| unanswerable | 37 |
Tổng không trả lời được: 41/194 = 21,1%; multiturn: 16,0%. Chia dev/test (seed 42, phân tầng theo loại, 117/77): `dev.jsonl`, `test.jsonl`. **Chỉ chỉnh τ, k, trọng số trên dev; chạy test một lần ở cuối.**

## Cách soạn và kiểm chứng
- Mỗi dòng có `gold_evidence`: đoạn văn bản nguyên văn từ một ô/đoạn của tài liệu. `ground_check verify` xác nhận từng đoạn có trong nguồn (so khớp chuỗi sau chuẩn hóa khoảng trắng); 194/194 dòng đạt.
- Dòng không trả lời được có `must_not_match`: từ khóa chủ đề không được xuất hiện trong corpus; kiểm tra tự động, đã dò thêm hơn 35 từ khóa liên quan (JWT hết hạn, SMTP, Nginx, timeout…). Một số câu hỏi "bẫy" nhắm vào ô placeholder chưa điền của tài liệu bàn giao.
- `relevant_passage_ids` để rỗng cho tới khi ingest: dùng `resolve_gold` ánh xạ `gold_evidence` sang chunk id.
- Câu hỏi và đáp án mẫu (`ground_truth`) do LLM soạn, chưa được người xác nhận; đáp án tham chiếu có thể thiếu chi tiết hoặc quá chặt.

## Hạn chế cần nêu trong luận văn
1. Nhãn là silver: chưa có độ đồng thuận giữa người gán nhãn. Một phần lớn câu hỏi `lookup` có thể dễ do bám sát từ ngữ trong tài liệu (rủi ro lexical leakage làm BM25 mạnh giả tạo).
2. Câu hỏi do cùng một LLM soạn nên phân bố khác truy vấn thật của người dùng; cần thêm `log`/`handwritten`.
3. Corpus nhỏ, một dự án, một công ty; tài liệu nội bộ: đã ẩn danh tên người/địa chỉ máy chủ trong bộ câu hỏi, cần xác nhận quyền dùng dữ liệu.
4. Gold dạng chuỗi bằng chứng, độ chi tiết chunk phụ thuộc parser; `resolve_gold` báo các dòng không ánh xạ được.

## Quy trình tiếp theo
1. Ingest 5 tệp (access_tag theo bảng trên) → `resolve_gold --from-db`.
2. `dataset_tools validate --require-resolved`.
3. Hai annotator rà soát `ground_truth` và gold (≥ 30% mẫu, tất cả dòng khó) → kappa bằng `build_dataset.py merge`.
4. Chạy `run_experiments` trên dev, chọn τ bằng `abstention`, chạy test một lần.
