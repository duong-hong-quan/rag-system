# Dàn bài trình bày luận văn (khớp với DEFENSE_SLIDES.pptx, 25 slide)

Bài nói **20 phút**. Slide 1–23 là phần nói, slide 24 là lời cảm ơn, slide 25 là phụ lục. Mốc thời gian dưới đây trùng với ghi chú người nói trong file slide.

| Phần | Tỉ trọng hội đồng | Mốc | Thời lượng | Slide |
|---|---|---|---|---|
| Bìa + Tóm tắt | 5% | 0:00–1:20 | 1.3 phút | 1–2 |
| I. Giới thiệu | 11% | 1:20–3:32 | 2.2 phút | 3–4 |
| II. Công trình liên quan | 10% | 3:32–5:32 | 2.0 phút | 5 |
| III. Phương pháp (đóng góp chính) | 40% | 5:32–13:08 | 7.6 phút | 6–13 |
| IV. Thực nghiệm & đánh giá | 15% | 13:08–16:08 | 3.0 phút | 14–18 |
| V. Triển khai | 15% | 16:08–19:08 | 3.0 phút | 19–22 |
| VI. Kết luận & hạn chế | 4% | 19:08–19:56 | 0.8 phút | 23 |

---

## Bìa và Tóm tắt

**Slide 1 · Bìa · [0:00]**
- Chào hội đồng, nói thứ tự trình bày.

**Slide 2 · Tóm tắt luận văn · [0:20, 1 phút]**
- Năm ý: bối cảnh → vấn đề → khoảng trống → câu hỏi → đóng góp.
- Bốn con số (tập tự viết 68 câu, chấm một lần): Recall@5 0.860 · MRR 0.770 · faithfulness 0.988 · answer relevancy 0.760 (chưa đạt).

## I. Giới thiệu

**Slide 3 · Bối cảnh và phát biểu vấn đề · [1:20, 1.2 phút]**
- Kho đánh giá: 5 tài liệu, 32 đơn vị văn bản, khoảng 84 nghìn ký tự, 3 ngôn ngữ.
- P1 truy hồi đa ngôn ngữ, có cấu trúc · P2 câu trả lời không truy vết được · P3 phân quyền.

**Slide 4 · Khoảng trống, câu hỏi nghiên cứu và đóng góp · [2:32, 1 phút]**
- Đọc RQ1–RQ3 nguyên văn.
- Đóng góp: kiến trúc module có phân quyền và trích dẫn; pipeline có ngưỡng chọn trên dữ liệu; đánh giá có khoảng tin cậy, báo cả chỗ không đạt.

## II. Công trình liên quan

**Slide 5 · Bảng công trình liên quan · [3:32, 2 phút]**
- Đi từng hàng: hướng đó làm gì, thiếu gì, luận văn dùng hay khác ở đâu.
- **Câu chốt:** đo trên loại tài liệu mà benchmark công khai ít có.

## III. Phương pháp (phần nặng điểm nhất)

**Slide 6 · Kiến trúc tổng thể · [5:32, 1.0 phút]**
- Hai luồng: nạp tài liệu (ngoại tuyến) và hỏi đáp (trực tuyến). Mỗi khối thay và đo riêng được.

**Slide 7 · Nạp tài liệu và chunking · [6:32, 0.8 phút]**
- Mỗi chunk mang locator. Excel lập chỉ mục theo cấu trúc sheet, không qua PDF.

**Slide 8 · Pipeline sáu bước · [7:20, 1.4 phút]**
- Đi sáu cột từ trái sang phải: đầu vào, cơ chế, đầu ra. Ví dụ xuyên suốt: ô message của screen 9, đáp án 500, ô H6:R11.

**Slide 9 · Bước 1: viết lại câu hỏi · [8:44, 0.7 phút]**
- Luật tất định. BM25 tăng 0.768 → 0.803, dense giảm 0.646 → 0.621, nên re-ranker dùng câu hỏi gốc.

**Slide 10 · Bước 2–3: truy hồi lai và RRF · [9:26, 0.8 phút]**
- BM25 và bge-m3 chạy song song; RRF theo thứ hạng, k = 20, trọng số 1.0 / 0.5; giữ 50 ứng viên.

**Slide 11 · Phân quyền · [10:14, 0.8 phút]**
- Bộ lọc nằm trong chính truy vấn, đoạn bị cấm không bao giờ được chấm điểm.

**Slide 12 · Bước 4–5: re-rank và guardrail · [11:02, 1.1 phút]**
- Chấm lại 20 ứng viên; τ = 0.51 được cố định trước khi chạy tập tự viết; dưới ngưỡng thì từ chối, không gọi LLM.
- Chỉ vào thang điểm: ví dụ giá vàng được 0.50.

**Slide 13 · Bước 6: sinh câu trả lời và trích dẫn · [12:08, 1.0 phút]**
- Prompt sáu luật; [n] được chuẩn hóa rồi đổi thành vị trí. Kiểm chứng từng luận điểm đã cài nhưng tắt.

## IV. Thực nghiệm & đánh giá

**Slide 14 · Tập dữ liệu · [13:08, 0.5 phút]**
- 68 câu tự viết (52 có đáp án, 16 không); nhãn commit trước khi chạy; chấm truy hồi trên 52 câu.

**Slides mới (deck 43 slide; số slide ở các mục cũ bên dưới cần cộng thêm số slide mới đứng trước)**
- Mỗi khái niệm có một slide ví dụ chạy thật trên tập 68 câu: chồng lấn (9, chạy chunker thật), RRF (13, câu 22), lọc quyền (16, câu minh họa ngoài tập), điểm tin cậy và ngưỡng τ (19, 16 câu không đáp án), một câu qua sáu bước (21, câu 22), một dòng file chấm (25, câu 36), Recall@5 và MRR (27), RAGAs (29, câu 1 và 36), chấm tay (31, câu 1, 57, 36, 44).
- Phần III: slide 8 chồng lấn, 12 và 14 (cơ sở bge-m3, RRF, re-ranker), 18 (cách chọn τ). Phần IV: pipeline đánh giá, file chấm, chỉ số truy hồi, tiêu chí RAGAs, tiêu chí chấm tay, độ tin cậy, mỗi mục kèm ví dụ ngay sau.

**Slide 15 · Cấu hình · [13:38, 0.4 phút]**
- Chỉ nói ba ý: hằng số được cố định trước khi chạy tập tự viết; re-ranker chấm câu hỏi gốc; re-rank là nút thắt về độ trễ khi không có GPU.

**Slide 16 · RQ1 · [14:02, 0.8 phút]**
- Chỉ vào biểu đồ khoảng tin cậy (tập tự viết, N = 52): BM25 0.755 / 0.646 → hybrid + re-rank 0.860 / 0.770.
- Recall@5 +10.5 điểm (khoảng [0.5; 21.4], p = 0.046), MRR +0.12. Khoảng tin cậy rộng vì chỉ có 52 câu có đáp án; cận dưới sát 0.

**Slide 17 · RQ2 · [14:50, 0.7 phút]**
- Từ chối đúng 13/16; chỉ từ chối nhầm 1/52 câu có đáp án; faithfulness 0.988 (264/269 claim).
- Relevancy 0.760 (chưa đạt 0.85), context precision 0.764 (chưa đạt 0.80). Lê Thành Vinh chấm 68 câu: 47/52 đúng, trích dẫn hỗ trợ 51/54; người chấm không viết nhãn nhưng chỉ có một người chấm nên chưa tính được độ đồng thuận.
- Nếu hỏi: 31 câu đợt hai được sinh và chấm sau khi đã biết các kết quả khác.
- Không có trên slide, nói khi được hỏi: relevancy 43 câu 0.781; context precision sau sửa 0.833.

**Slide 18 · RQ3 · [15:32, 0.6 phút]**
- Re-rank tăng MRR, đổi bằng thời gian. Rewrite giúp BM25, hại dense.
- So với RAG một tầng: truy hồi tốt hơn, câu trả lời chưa thấy khác biệt trên 19 câu.

## V. Triển khai

**Slide 19 · Kiến trúc triển khai · [16:08, 0.6 phút]**
- Bảy dịch vụ Docker Compose và Gemini API bên ngoài; cổng chất lượng trước khi push.

**Slide 20 · Giao diện và trích dẫn · [16:44, 0.8 phút]**
- Bấm [1] mở đúng sheet SCREEN-009, vùng H6:R11. Câu giá vàng bị từ chối.

**Slide 21 · Độ trễ và tải · [17:32, 1.0 phút]**
- Có re-rank: P50 33.3 s, P95 44.3 s (re-rank 22.8 s). Không re-rank: P95 khoảng 8.8 s (ước tính).

**Slide 22 · Kiểm thử và bảo mật · [18:32, 0.6 phút]**
- Coverage 72.2 / 55.6% ở bản đánh giá, 98.6 / 92.8% sau đó. Còn lỗi ở dependency dev.
- Nói khi được hỏi: pip-audit 90 cảnh báo trong 7 gói, chưa quét lại.
- Phân quyền đã vá và deploy, kể cả đường truy vấn; mới kiểm bằng unit test, chưa kiểm toán độc lập.

## VI. Kết luận & hạn chế

**Slide 23 · Kết luận, thảo luận, hạn chế · [19:08, 0.8 phút]**
- RQ1: xếp hạng tốt hơn, không tìm thêm đáng kể. RQ2: trung thực trên mẫu nhỏ, relevancy chưa đạt. RQ3: rewrite chỉ giúp BM25, re-rank tốn thời gian.
- **Thảo luận** là phần đã làm nhưng chưa đạt hoặc chưa tốt hơn. **Hạn chế** là phần luận văn không đề xuất làm. Đừng trộn hai nhóm.

**Slide 24 · Cảm ơn · [19:56]**

---

## Phụ lục (chỉ mở khi được hỏi)

**Slide 25 · Mức đạt O1–O5:** O1, O4, O5 đạt; O2 đạt ở ước lượng điểm; O3 một phần.

Các câu hỏi sau không có slide riêng, cần trả lời miệng:
- **Sao chỉ tiêu bị đổi sau khi có kết quả?** Proposal đầu đặt hơn BM25 +10 điểm và P95 ≤ 6 s, đều không đạt (+1.8 điểm; 44.3 s có re-rank, khoảng 8.8 s không). Proposal được sửa sau khi đã biết kết quả, giảng viên hướng dẫn đồng ý; luận văn thảo luận cả chỉ tiêu đã bỏ.
- **Chọn k, trọng số, re-ranker, τ thế nào?** Cố định trước khi chạy tập tự viết, trên một tập phát triển riêng không báo cáo trong luận văn. Bảng độ nhạy trên tập tự viết (slide 14, 18) chỉ để kiểm tra: sau re-rank, mọi tổ hợp k ∈ {20, 60}, trọng số dense ∈ {1.0, 0.7, 0.5, 0.3} cho Recall@5 0.855–0.861; τ = 0.51 cho F1 từ chối 0.867, gần mức cao nhất 0.875 ở τ = 0.52.
- **Tải đồng thời?** Không re-rank: 11.9 request/giây ở 5 worker, P95 0.85 s. Có re-rank: 0.10 request/giây. Không request nào lỗi.

## Gợi ý khi bảo vệ
- Công thức (1) ở slide 10 và (2) ở slide 12: nói bằng lời, chỉ giải thích ký hiệu khi được hỏi.
- Đừng để phần IV–V lấn thời gian của phần III.
- Nếu trễ giờ: rút ngắn slide 5, 15 và 19 trước.
- Câu hỏi nên tập trả lời trước: sao khoảng tin cậy của Recall@5 rộng và cận dưới chỉ +0.5? sao chỉ tiêu bị điều chỉnh sau khi có kết quả? sao relevancy chưa đạt? ai chấm câu trả lời và có độc lập không? tham số được chọn bằng gì trước khi chạy tập tự viết?
