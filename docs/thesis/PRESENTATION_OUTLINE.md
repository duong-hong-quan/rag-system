# Dàn bài trình bày luận văn (bản gọn, theo tỉ trọng của hội đồng)

Giả định bài nói **20 phút**; nếu thời lượng khác thì nhân lại theo %. Mỗi mục là một slide, ghi sẵn lời nói chính (≤ 2 câu).

| Phần | % | Phút | Slide |
|---|---|---|---|
| Abstract | 5 | 1.0 | 1 |
| I. Introduction | 11 | 2.2 | 2–3 |
| II. Related works | 10 | 2.0 | 1–2 |
| III. Đóng góp chính | 40 | 8.0 | 6–7 |
| IV. Thực nghiệm & đánh giá | 15 | 3.0 | 3–4 |
| V. Triển khai hệ thống | 15 | 3.0 | 3 |
| VI. Kết luận & hạn chế | 4 | 0.8 | 1 |

---

## Abstract (1 phút, 1 slide)
Tỉ lệ trong đoạn: bối cảnh 10% · vấn đề 10% · gap 10% · RQ 20% · đóng góp còn lại.
- **Bối cảnh:** tài liệu dự án OPEN EX (Excel/PDF/Word, tiếng Nhật–Việt–Anh) nằm rải rác, nhân viên mới khó tra cứu.
- **Vấn đề:** hỏi đáp trên kho tài liệu riêng, cần đúng nguồn và phân quyền.
- **Gap:** RAG hiện có hay dùng baseline lexical yếu, ít kiểm tra abstention/trích dẫn trên dữ liệu nội bộ.
- **RQ:** RQ1 hybrid + rerank có hơn BM25? RQ2 câu trả lời có trung thực, đúng nguồn? RQ3 rewrite và rerank đóng góp gì?
- **Đóng góp (1 câu):** hệ thống RAG dạng module, đánh giá trung thực, và phát hiện 3 lỗi cấu hình làm sai lệch kết quả.

## I. Introduction (2.2 phút)
- **Bối cảnh:** chuyển đổi số xây dựng, tri thức nằm trong tài liệu dự án.
- **Vấn đề:** tìm sai tài liệu, trả lời bịa, lộ dữ liệu giữa dự án.
- **Gap:** thiếu pipeline vừa đúng, vừa từ chối khi không biết, vừa tôn trọng quyền truy cập.
- **RQ1–RQ3** (trình bày nguyên văn, 1 slide).
- **Đóng góp:** (1) kiến trúc module + phân quyền ở bước lọc SQL; (2) pipeline có guardrail và trích dẫn có vị trí (sheet/trang/mục); (3) đánh giá có CI bootstrap và tự chỉ ra giới hạn.

## II. Related works (2 phút, 1–2 slide)
Một bảng duy nhất: hướng → công trình đại diện → hạn chế → chỗ luận văn khác.
- BM25 / dense (DPR) / hybrid + RRF: hybrid thường thắng khi baseline lexical yếu.
- Cross-encoder rerank; RAG nhiều tầng (query rewriting).
- RAG có phân quyền / cách ly tenant.
- Đánh giá RAG: RAGAS (faithfulness, relevancy), κ giữa người chấm.
- **Câu chốt:** các công trình ít báo cáo kết quả âm và giới hạn; luận văn báo cáo cả hai.

## III. Đóng góp chính (8 phút, 6–7 slide)
1. **Kiến trúc tổng thể (1 slide, hình 3.1):** Ingestion offline → Query online → Guardrail → Generation → Citation → SSE. Nhấn mạnh "module thay thế được".
2. **Ingestion & chunking (1 slide):** parser theo định dạng, chunk giữ locator; xlsx → chuẩn hóa để giữ cấu trúc sheet.
3. **Truy hồi lai (1 slide):** BM25 trong bộ nhớ + bge-m3 dense trên pgvector HNSW → RRF có trọng số (k=20, w=[1.0, 0.5]).
4. **Rerank + guardrail (1 slide):** bge-reranker-v2-m3 trên câu hỏi gốc; ngưỡng τ=0.51 chọn trên dev; dưới ngưỡng thì từ chối.
5. **Sinh câu trả lời & trích dẫn (1 slide):** prompt có căn cứ, [n] ánh xạ về sheet/trang/mục/ảnh.
6. **Phân quyền & cache (1 slide):** lọc `access_tag` + `project_id` ngay trong SQL, BM25 theo phạm vi, cache theo tenant có epoch.
7. **Phát hiện chính (1 slide):** 3 lỗi cấu hình ban đầu: MiniLM tiếng Anh cắt 66% chunk; dùng FTS thay BM25 với trọng số bằng nhau; xlsx lập chỉ mục qua PDF. Sau khi sửa, kết quả đổi theo.

## IV. Thực nghiệm & đánh giá (3 phút, 3–4 slide)
- **Dataset (1 slide):** 194 câu hỏi nhãn bạc (95/21/10/31/37 theo loại), tách dev/test 60/40, seed 42; test N=56. Nhãn được kiểm một phần (77 câu).
- **Cấu hình (nửa slide):** bootstrap CI 1000 lần seed 13; τ chọn trên dev; judge là một mô hình, người chấm là một người.
- **Bảng kết quả (1–2 slide), gắn RQ:**

| RQ | Kết quả (test) |
|---|---|
| RQ1 | BM25 0.848 / 0.677 → hybrid+rerank 0.866 / 0.789 (Recall@5 / MRR). Recall chỉ +1.8 pt (p=0.81), MRR +0.11. Hơn RAG một tầng (0.734) khoảng +13 pt. |
| RQ2 | Từ chối đúng 13/18; trả lời 91.5% câu có đáp án; faithfulness 0.957 (106/110); relevancy 0.820 trên 19 câu, 0.781 trên 43 câu (dưới mục tiêu 0.85); context precision 0.794, sau khi sửa truy hồi câu nối tiếp 0.833; người chấm 19/19 đúng. |
| RQ3 | Rewrite giúp BM25 +3.5 pt nhưng hại dense −2.5 pt; rerank thêm +0.08–0.12 MRR và ≈4.9 s (GPU laptop); so với RAG một tầng ở 19 câu trả lời: faithfulness, relevancy ngang nhau, đủ ý 19 so với 17; ablation từng thành phần ở mức câu trả lời chưa chạy. |

- **Nói thẳng:** +10 pt như proposal không đạt (chỉ tiêu đã điều chỉnh sau khi có kết quả), mẫu nhỏ, một judge, nên kết luận mang tính định hướng.

## V. Kết quả triển khai hệ thống (3 phút, 3 slide, chủ yếu hình ảnh)
- **Giao diện (1–2 slide):** ảnh chụp dual-pane: chat bên trái, bản gốc bên phải, bấm [n] nhảy đến đúng sheet/trang và tô vùng; ảnh câu hỏi bị từ chối.
- **Triển khai (nửa slide):** Docker Compose (backend, Postgres+pgvector, frontend), cổng chất lượng ruff/mypy/213 unit test.
- **Hiệu năng (1 slide):** độ trễ P50 33.3 s / P95 44.3 s có rerank trên CPU (rerank chiếm 22.8 s); không rerank P95 ≈ 8.8 s; tải 3.9 / 11.9 / 7.6 req/s ở 1 / 5 / 10 worker. Ngưỡng P95 ≤ 6 s của proposal không đạt; chỉ tiêu đã điều chỉnh thành đo và giải thích.

## VI. Kết luận & hạn chế (0.8 phút, 1 slide)
- **Kết luận theo RQ:** RQ1 xếp hạng tốt hơn nhưng không tìm thêm; RQ2 trung thực, ghi nhận trên mẫu nhỏ; RQ3 chỉ đo mức truy hồi.
- **Hạn chế:** nhãn bạc; một judge, một người chấm (19/50 câu); 56 câu test; relevancy dưới ngưỡng; chưa có ablation cuối; độ trễ trên CPU; chưa có model tự host; một số endpoint chưa yêu cầu đăng nhập.
- **Hướng tiếp:** chạy ablation đầy đủ, chấm đủ 50 câu và thêm người chấm, GPU cho rerank.
- **Mức đạt mục tiêu (đã điều chỉnh):** O1, O2, O4 đạt; O3, O5 một phần.

---

## Gợi ý dùng khi bảo vệ
- Bỏ hết công thức ở slide chính; để dành cho slide phụ (backup) và trả lời khi hỏi.
- Thứ tự nhấn: **Phần III (8 phút)** là nơi hội đồng chấm nhiều nhất, đừng để IV–V ăn thời gian của nó.
- 5 slide phụ: mục tiêu O1–O5, chỉ tiêu đã điều chỉnh, cam kết khác của proposal, bảng CI/p-value, abstention và cách chọn cấu hình.
- Câu hỏi nên tập trả lời trước: sao recall chỉ +1.8 pt? sao chỉ tiêu bị điều chỉnh sau khi có kết quả? sao relevancy chưa đạt? nhãn bạc có đáng tin không? ai chấm file Excel?
