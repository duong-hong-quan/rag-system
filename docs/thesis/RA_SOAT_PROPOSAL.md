# Rà soát proposal (15/08/2026) theo góp ý của thầy

Quy tắc:
1. **Limitation:** điều proposal không đề xuất.
2. **Đề xuất nhưng chưa làm:** gỡ khỏi proposal.
3. **Đã làm nhưng kết quả không tốt hơn:** đưa vào Discussion.

## Nhóm 1. Chưa làm: gỡ hoặc sửa trong proposal

| # | Proposal viết | Chỗ trong proposal | Thực tế | Đề xuất |
|---|---|---|---|---|
| 1 | LLM tự host, triển khai tự host | Bảng 1, §1.5, Bảng 3, Bảng 7 | Chỉ dùng API | Gỡ |
| 2 | Chia đoạn phân cấp theo ngữ nghĩa | §2.3, Hình 2 | Không làm (tuỳ chọn) | Gỡ |
| 3 | ColBERT, RAG-Fusion, HyDE | Tóm tắt, Bảng 3, §2.3 | Không làm (tuỳ chọn) | Gỡ khỏi phần phương pháp; vẫn được nhắc ở related work |
| 4 | Cross-encoder huấn luyện với hard negative | §2.3 | Dùng mô hình có sẵn | Sửa câu |
| 5 | Bộ câu hỏi lấy từ truy vấn thật của người dùng | §2.5 (1) | Câu hỏi do LLM soạn | Sửa thành bộ silver |
| 6 | Hai người gán nhãn, người thứ ba phân xử | §2.5 (2)(3) | Một người và một LLM kiểm | Sửa |
| 7 | Ít nhất 5 người chấm, kappa ≥ 0.6 | Tóm tắt, O5, §2.5, Bảng 4, Bảng 6 | Một người | Sửa thành một người, bỏ kappa |
| 8 | So sinh câu trả lời khi bỏ rerank và bỏ viết lại | §2.5 Baseline | Chỉ so với RAG một tầng | **Làm được** (đã bật billing), hoặc gỡ |
| 9 | Load test bằng Locust trên endpoint | Bảng 4, Bảng 6 | Script riêng, không qua HTTP | Sửa mô tả công cụ và phạm vi |
| 10 | Độ ổn định dịch vụ (uptime), tỉ lệ trích dẫn mở được | §3.3 KPI (iv) | **Chưa đo** | Tỉ lệ trích dẫn **đo được**; uptime nên gỡ |
| 11 | Theo dõi tỉ lệ truy hồi trúng khi vận hành | §2.4 | Có log và request ID, không thấy chỉ số này | Gỡ ý này |
| 12 | Tài liệu RFI, hợp đồng, bản vẽ, tiêu chuẩn xây dựng | Tóm tắt, §1.1, Bảng 2 | Kho là tài liệu của một hệ thống đặt vật liệu | **Hỏi thầy:** thu hẹp mô tả miền |

## Nhóm 2. Đã làm, kết quả không đạt hoặc không tốt hơn: đưa vào Discussion

| Nội dung | Kết quả |
|---|---|
| Hơn BM25 ít nhất 10 điểm Recall@5 | +1.8 điểm, p = 0.81 |
| P95 ≤ 6 s | 44.3 s có rerank, khoảng 8.8 s không rerank |
| Answer relevancy ≥ 0.85 | 0.820 (19 câu), 0.781 (43 câu) |
| Context precision ≥ 0.80 | 0.794; 0.833 sau thay đổi hậu kỳ |
| Rerank | Tăng MRR nhưng giảm Recall@5, rất chậm |
| Vector đơn lẻ | Kém BM25 |
| Viết lại câu hỏi | Giúp BM25, hại vector |
| So với RAG một tầng ở mức câu trả lời | Gần như không khác |
| Thử nghiệm prompt | Tăng nhẹ, có một câu sai ngày |

Giữ cả **chỉ tiêu gốc** và số đo trong Discussion.

## Nhóm 3. Còn làm được trước 22/12

| Việc | Hiện tại |
|---|---|
| Người chấm đủ 50 câu | Chờ Vinh chấm 31 câu |
| Không còn lỗi high/critical | Dependency dev còn 1 critical, 3 high; Python chưa quét lại |
| Test tích hợp "không lỗi đường chính" | Có test; report chưa báo kết quả |
| Hướng dẫn sử dụng (deliverable §3.1) | Chưa thấy trong `docs/` |
| Mục 8 và 10 ở nhóm 1 | Xem trên |

## Nhóm 4. Limitation thật

- Một kho tài liệu, một dự án: khó khái quát.
- Mẫu đánh giá nhỏ.
- Chấm tự động bằng LLM có thể thiên lệch.
- Độ trễ chỉ đúng ở quy mô và tải đã đo.
- Ngoài phạm vi từ đầu: OCR, CAD/BIM, SSO doanh nghiệp, chứng nhận kiểm toán, nghiên cứu dài hạn.

Bốn ý đầu đã có trong §4.3 của proposal.

Chưa rõ nên xếp đâu: các endpoint chưa yêu cầu đăng nhập. Đây là lỗi, nên **sửa** hơn là ghi limitation.

## Report cần đổi

1. Thêm mục **Discussion** trước Conclusions, chứa nhóm 2.
2. Viết lại **Limitations**, chỉ còn nhóm 4.
3. Bỏ các dòng "Not done", "Removed by revision" trong bảng cam kết.
4. Mục tiêu theo proposal đã sửa; một câu ghi proposal được sửa sau khi có kết quả, giảng viên đồng ý.
5. Đồng bộ slide, study guide.
