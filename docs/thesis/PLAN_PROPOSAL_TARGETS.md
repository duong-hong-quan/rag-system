# Kế hoạch còn lại đến ngày bảo vệ (22/12/2026)

Cập nhật 15:20 ngày 04/12/2026, theo chỉ tiêu đã điều chỉnh. Chỉ tiêu gốc và kết quả được giữ trong phụ lục luận văn.

## 1. Mục tiêu O1–O5

| Mục tiêu | Chỉ tiêu (đã điều chỉnh) | Đo được | Mức đạt |
|---|---|---|---|
| O1 Hệ thống | RAG container hoá, trích dẫn, giao diện | đã triển khai | Đạt |
| O2 Truy hồi | Recall@5 ≥ 0.85, MRR ≥ 0.75 | 0.866 / 0.789 | Đạt (ước lượng điểm) |
| O3 Groundedness | faithfulness ≥ 0.90, relevancy ≥ 0.85 | 0.957 / 0.820 | Một phần |
| O4 Độ trễ | đo khi tải, theo bước, so baseline một tầng | đã đo | Đạt |
| O5 Người chấm | 1 người, ≥ 50 câu, ≥ 85% chấp nhận | 19 câu, 94.7% | Một phần |

## 2. Cam kết khác của proposal

| Cam kết | Hiện tại | Còn lại |
|---|---|---|
| Context precision ≥ 0.80 | 0.794 (59 câu) | xem mục 6 |
| Coverage lõi ≥ 80% | 98.6 / 92.8% | đã merge 04/12, sau bản đánh giá |
| Không còn high/critical | frontend production sạch | đã merge 04/12; còn dev deps (1 critical, 3 high), Python chưa quét lại |
| Prompt injection | 0/12 | xong, ghi là mẫu nhỏ |
| So với RAG một tầng | truy hồi và độ trễ | mức câu trả lời chưa so |
| LLM tự host | không làm | ghi trong Limitations |

## 3. Việc còn lại

| Hạn | Việc | Ai |
|---|---|---|
| 04/12 | Gửi Vinh file 24 câu | bạn |
| 05/12 | Viết/rà report | bạn |
| 05/12 sau 15:00 | Sinh 7 câu còn lại, xuất file đợt 2 | tôi, khi bạn nhắn |
| sớm | Giảng viên hướng dẫn đã xác nhận: lưu bản ký hoặc email | bạn |
| sớm | Đổi mật khẩu superadmin trên server nếu còn dùng mật khẩu mặc định cũ | bạn |
| khi Vinh trả file | Tính tỉ lệ chấp nhận, cập nhật report và slide (O5) | tôi |
| trước 22/12 | Tập trình bày 20 phút, lướt slide kiểm tra biểu đồ | bạn |

O5 đạt khi ít nhất 43/50 câu được chấp nhận. Đợt đầu được 18/19, nên 31 câu mới cần ít nhất 25.

## 4. Không làm

- Chạy lại test cho tới khi relevancy vượt 0.85.
- Đạt +10 điểm so với BM25, P95 ≤ 6 s, năm người chấm (đã điều chỉnh).
- LLM tự host, hierarchical chunking, ColBERT, RAG-Fusion.

## 5. Chưa sửa, nên biết khi bị hỏi

Các endpoint danh sách phiên bản tài liệu, media, xem trước bảng tính và job ingestion không yêu cầu đăng nhập.

## 6. Kế hoạch cho relevancy và context precision

Hiện tại: relevancy 0.820 (cần 0.85, 19 câu); context precision 0.794 (cần 0.80, 59 câu).

### Quy tắc chốt trước khi chạy

- Chọn cấu hình trên **dev**, chạy **test một lần**, nhận kết quả dù đạt hay không.
- Số mới ghi là đo bổ sung sau khi đã biết kết quả, đặt cạnh số gốc.
- Chỉ nhận thay đổi khi: faithfulness ≥ 0.90, không thêm câu sai, tỉ lệ từ chối câu không có đáp án không giảm.

### A. Context precision (làm trước, không tốn hạn mức Gemini)

1. Câu nối tiếp đang thấp nhất (0.550, 9 câu). Thử trước đó: ghép câu hỏi trước vào truy hồi và rerank cho 0.833, nhưng từ chối câu không có đáp án từ 3/3 còn 1/3.
2. Biến thể mới: truy hồi và rerank dùng câu đã ghép; guardrail vẫn chấm bằng câu hỏi gốc. Nếu chưa ổn, thử chỉ ghép khi câu hỏi là câu tỉnh lược.
3. Chọn trên 18 câu multiturn của dev, rồi chạy test một lần và đo lại Recall@5, MRR, abstention.
4. Rủi ro: dev chỉ có 1 câu nối tiếp không có đáp án, nên bằng chứng về guardrail yếu.

### B. Answer relevancy

1. **Đo đủ mẫu, cấu hình giữ nguyên:** chấm relevancy trên toàn bộ câu trả lời đã sinh cho O5 (43, sau đó 50) thay vì 19. Không đổi hệ thống. Kết quả có thể cao hoặc thấp hơn 0.820.
2. Nếu vẫn dưới 0.85: sửa prompt (câu đầu trả lời thẳng và nhắc lại chủ thể; không thêm quy tắc liên quan, hình, tổng kết; giữ đúng ngày). Thử trước đó: +0.028 ghép cặp trên test, nhưng một câu sai ngày.
3. So trên dev bằng mô hình chính, khoảng 20 câu mỗi bên, chấm mù chung một lượt.
4. Chỉ chạy test nếu dev tốt hơn rõ (mức dao động của giám khảo khoảng 0.03).

### Kết quả chạy chiều 04/12

- A: guardrail theo câu gốc, đoạn văn theo câu ghép: **0.833** [0.757, 0.901], đã cài trên nhánh `feat/followup-context` (mặc định tắt, chưa commit); còn đo faithfulness cho 9 câu nối tiếp.
- B1: 43 câu: **0.781** [0.761, 0.801]. Thiếu 0.07, prompt trước đó chỉ thêm khoảng 0.03: đề xuất dừng B.

### Kết quả tối 04/12 (đã bật billing)

- Câu nối tiếp đạt điều kiện, bật mặc định, đã push `feat/followup-context`, chờ PR và merge.
- So câu trả lời với RAG một tầng (19 câu): không khác về faithfulness và relevancy.
- O5: đủ 50 câu đã xuất, chờ Vinh chấm 31 câu.
- Tối 04/12: đã merge cả ba nhánh (follow-up, coverage, bảo mật) vào main.

### Lịch

| Ngày | Việc |
|---|---|
| 04–05/12 | A; B1 trên 43 câu |
| 05/12 sau 15:00 | sinh 7 câu O5 còn lại; dùng phần hạn mức thừa cho dev của B |
| 06–07/12 | B2, B3 |
| 08/12 | chạy test một lần (nếu dev đạt) |
| 09/12 | cập nhật report, slide; dừng thử |

### Lưu ý

- Đổi prompt hoặc truy hồi thì câu trả lời Vinh chấm là của cấu hình cũ. Giữ O5 và các số gốc cho cấu hình đã đánh giá; cấu hình mới báo cáo là thử nghiệm bổ sung.
- Context precision chỉ thiếu 0.006, khoảng tin cậy 0.71–0.87: vượt 0.80 cũng chưa khác biệt về thống kê.
- Không bảo đảm đạt. A nhiều khả năng đạt về điểm, vấn đề là guardrail; B khó đoán hơn.
