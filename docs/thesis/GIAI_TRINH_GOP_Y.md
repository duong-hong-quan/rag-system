# Bảng giải trình chỉnh sửa theo góp ý của Hội đồng

Đề tài: A Modular Retrieval-Augmented Generation System for Enterprise Knowledge Question Answering in the Construction Digital Transformation Domain
Học viên: Dương Hồng Quân. Hội đồng họp ngày 24/12/2026. Bản nháp ngày 29/12/2026.

Số trang là số in trên báo cáo. Trạng thái: **Đã sửa**, **Một phần**, **Chưa làm được** (ghi thành hạn chế).

## 1. PGS.TS Đặng Trần Khánh (phản biện)

| Góp ý | Nội dung chỉnh sửa | Vị trí | Trạng thái |
|---|---|---|---|
| Re-ranking theo tiêu chí nào? | Nêu rõ tiêu chí duy nhất là độ liên quan giữa đoạn văn và câu hỏi do cross-encoder ước lượng; không dùng ngày, loại tài liệu hay độ phổ biến | 3.3.3 (tr. 14) | Đã sửa |
| Đánh giá kết quả của reranker thế nào? | Ở mức truy hồi: Recall@5 0,776 lên 0,855, MRR 0,657 lên 0,771. Ở mức câu trả lời: xem dòng dưới | 4.4, 4.7 (tr. 26, 31) | Đã sửa |
| Chấm đối chứng câu trả lời khi bật/tắt re-ranking trên cùng bộ câu hỏi, kèm độ trễ | So trên đủ 52 câu: có re-ranking đúng 47, không có đúng 48 (p = 0,72), tức không thấy lợi ích ở câu trả lời. Độ trễ trung vị đầu cuối 10,35 s so với khoảng 4,98 s. Chấm mù bằng LLM | 4.7, Bảng 4.10 | Đã sửa |
| Thống nhất người soạn câu hỏi và người chấm ở 4.3 và 7.3 | Tác giả soạn câu hỏi; Lê Thành Vinh chấm. Đã thống nhất toàn báo cáo | 4.3, 4.8, 7.1, 7.3 | Đã sửa |
| Trình bày riêng mục tiêu ban đầu và mục tiêu điều chỉnh | Thêm bảng hai cột mức đạt | 7.2, Bảng 7.1 (tr. 47) | Đã sửa |

## 2. TS Lê Thanh Hải (thư ký)

| Góp ý | Nội dung chỉnh sửa | Vị trí | Trạng thái |
|---|---|---|---|
| Lỗi double-sigmoid ở bộ từ chối | Đã sửa mã nguồn, ngưỡng tương đương τ = 0,04. Tính lại trên 68 câu: không quyết định nào thay đổi. Báo cáo ghi cả công thức cũ và mới | 3.3.5 (tr. 15) | Đã sửa |
| Sai khác 0,860/0,770 và 0,855/0,771 | Hai nhãn trong Bảng 4.2 bị đảo. Cấu hình triển khai là 0,855/0,771; số 0,860/0,770 thuộc biến thể chấm bằng câu hỏi đã viết lại. Mức tăng so với BM25 sửa thành +10,0 điểm [0,0; 20,5], p = 0,048 | Bảng 4.2 và toàn báo cáo | Đã sửa |
| Mâu thuẫn độ trễ Bảng 4.9 và 5.2 | Bảng 4.9 không còn cột độ trễ; mọi số độ trễ dẫn về một bảng ở mục 5.5 | 4.6, 5.5 | Đã sửa |
| Mâu thuẫn cache BM25 ở 3.3.2 và 5.4 | Lần đánh giá chính dùng bản có cache; đo tải tháng 11 thực hiện trước khi có cache | 3.3.2, 5.5 | Đã sửa |
| Tắt/sửa bộ viết lại câu hỏi | Báo cáo rõ là không có lợi ở mức truy hồi và câu trả lời (47 câu đúng cả khi bật lẫn khi tắt). Giữ nguyên cấu hình đã đánh giá, ghi thành hạn chế | 4.4, 4.7, 7.1, 7.3 | Một phần |
| Bật bộ kiểm chứng trích dẫn | Đã đo bản đối chiếu từ vựng trên 54 câu trả lời: gắn cờ 28 câu, gồm cả 3 câu người chấm loại nhưng cũng 25 câu được chấp nhận. Quá chặt nên không bật mặc định, ghi thành hạn chế | 6.2, 7.3 | Một phần |
| Đánh giá câu trả lời cho baseline (RQ3) | RAG đơn giản đúng 41/52, hệ thống đúng 47/52 (p = 0,04) | 4.7, 7.1 | Đã sửa |
| Đối chứng long-context LLM | Đưa cả kho tài liệu vào prompt đúng 50/52, hệ thống đúng 47/52 (p = 0,26) | 4.7, 6.3 | Đã sửa |
| Giảm K2 < 15 để tăng context precision | Context precision tăng nhẹ: 0,755 (K2 = 15), 0,771 (K2 = 8), 0,784 (K2 = 5), vẫn dưới 0,80. Số câu đúng giảm: 47, 45, 43 trên 52. Vì vậy giữ K2 = 15 | 4.7, Bảng 4.10 | Đã sửa |
| Thêm người chấm (κ) | Vẫn một người chấm, không tính được κ. Ghi thành hạn chế do thời gian nghiên cứu khoảng 3 tháng | 7.3, 7.4 | Chưa làm được |
| Test injection trên đúng gemini-3-flash-preview | 12 ca gốc: 0 thành công. Mở rộng 60 ca trên 5 câu hỏi thật: 4 thành công. Kết luận cũ đã được sửa | 5.3, Bảng B.2 | Đã sửa |
| Đánh số trang, bìa, Declaration, Mục lục | Số trang liên tục; bìa có MSHV và tháng/năm; bỏ "(RAG)" ở Declaration; Mục lục có danh mục hình và bảng | Bìa, phần đầu | Đã sửa |

## 3. TS Nguyễn Xuân Sâm (chủ tịch)

| Góp ý | Nội dung chỉnh sửa | Vị trí | Trạng thái |
|---|---|---|---|
| Mở rộng dữ liệu, dự án, chuyên gia; độ nhất quán người chấm và LLM-judge | Chấm lặp bằng LLM trùng 316/317 câu, chỉ cho thấy độ lặp lại, không thay được người chấm thứ hai. Phần còn lại ghi thành hạn chế do thời gian nghiên cứu khoảng 3 tháng | 4.7, 7.3, 7.4 | Một phần |
| Ablation ở mức câu trả lời, so với RAG đơn giản và ngữ cảnh dài | Bổ sung mục 4.7: sáu cấu hình đối chứng trên 52 câu, gồm số câu đúng, faithfulness, context precision và thời gian sinh | 4.7 | Đã sửa |
| Lý do giữ query rewriting | Nêu rõ chưa chứng minh được hiệu quả; giữ vì cấu hình đã chốt trước khi chạy đánh giá | 4.4, 6.1 | Đã sửa |
| Tối ưu re-ranking (P95 16,3 s so với 6 s) | Rerank 10 thay vì 20 ứng viên giảm khoảng nửa thời gian rerank, Recall@5 0,892 so với 0,860 trên 42 câu (p = 0,23). Mục tiêu 6 s vẫn không đạt, kể cả khi tắt re-ranking (P95 khoảng 9,0 s); ghi thành hạn chế | 4.4, 6.4, 7.3 | Một phần |
| Kiểm thử tải đầu cuối với LLM thật | Đã đo ngắn với gemini-3-flash-preview: không re-ranking, trung bình khoảng 6 s ở 10 người dùng; có re-ranking, khoảng 39 s ở 5 người dùng. Số liệu mang tính tham khảo. Đồng thời sửa lỗi trúng cache trong bảng đo tải cũ. Ghi thành hạn chế | 5.5, Bảng 5.3, 5.4, 7.3 | Một phần |
| Cơ sở điều chỉnh mục tiêu | Nêu thời điểm và lý do điều chỉnh, và mức đạt theo cả hai bộ mục tiêu | 7.2 | Đã sửa |
| Phân quyền, prompt injection, dữ liệu gửi LLM ngoài | Viết lại kết quả injection; thêm đoạn về văn bản mật và nhà cung cấp ngoài | 5.3 | Đã sửa |
| Thống nhất vai trò tác giả/người chấm ở 7.3 | Như mục 1 | 7.3 | Đã sửa |
| Câu 1: đóng góp mới | Đóng góp là tích hợp và đánh giá, không phải thuật toán mới | 1.5 | Đã sửa |
| Câu 2: độ tin cậy, tổng quát hoá | Khoảng tin cậy chạm 0; kết quả giới hạn trong một dự án, năm tài liệu | 4.3, 7.3 | Đã sửa |
| Câu 3: rewriting và re-ranking | Rewriting thêm từ gây nhiễu và bỏ ngữ cảnh; re-ranking chấm từng cặp nên chậm | 4.4, 6.4 | Đã sửa |
| Câu 4: faithfulness cao, relevancy thấp | Câu trả lời dài và câu hỏi nối tiếp kéo giảm relevancy; 15 đoạn chỉ có khoảng 1,7 đoạn hữu ích | 6.2 | Đã sửa |
| Câu 5: cơ sở chọn τ | Bổ sung cơ sở chọn và bảng độ nhạy | 4.5 (tr. 29) | Đã sửa |
| Câu 6: tài liệu mật và P95 | Lọc quyền trước khi chấm điểm; đoạn văn người dùng được đọc vẫn gửi ra LLM ngoài, kèm các phương án giảm rủi ro | 5.3, 6.4 | Đã sửa |
