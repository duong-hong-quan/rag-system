# Rà soát report trước bảo vệ (22/12/2026)

Bản rà: `report.pdf` 65 trang, ngày 05/12/2026. "tr." là số trang in; số PDF = tr. + 10 (thân bài), roman + 1 (phần đầu), tr. + 55 (References và phụ lục).

Mức: **A** = hội đồng có thể dùng để đánh trượt hoặc trừ nặng. **B** = sẽ bị hỏi. **C** = trình bày.

---

## Cập nhật 05/12 (sau khi sửa report)
- **A1:** bạn đã chuyển gói trả phí. 7.3 ghi các lần đánh giá chạy trước khi chuyển. Vẫn nên báo công ty và xin xác nhận bằng văn bản cho dữ liệu đã gửi.
- **A2:** còn mở. Report chưa khai báo việc dùng AI.
- **A3:** đóng theo bạn (proposal là bản thảo). Câu "with the supervisor's approval" vẫn giữ trong report.
- **A4:** đã sửa cả ba.
- **A5:** đã thêm đánh giá của người chấm (49/50, mức câu trả lời) vào 7.1.
- **A6:** chưa làm.
- **B12, B13:** mục 5.2, 6.4, B.5 đã viết lại theo kết quả quét mới. Code sửa nằm ở nhánh `fix/security-scan`, **chưa commit, chưa merge, chưa deploy**.
- Số trang bên dưới theo bản 65 trang cũ.

---

## 1. Phải xử lý trước (mức A)

### A1. Tài liệu confidential gửi qua Gemini gói miễn phí (tr. 20, 25, 36, 44)
- Report ghi rõ: hai tài liệu `confidential`, passage được gửi ra LLM ngoài, và dùng "free-tier quota".
- [Điều khoản Gemini API](https://aistudio.google.com/docs/terms) (hiệu lực 23/03/2026): với gói không trả phí, Google dùng nội dung để cải thiện sản phẩm, người của Google có thể đọc, và yêu cầu không gửi thông tin nhạy cảm, bí mật. (Ngoại lệ cho người dùng ở EEA, Thụy Sĩ, Anh.)
- Câu hỏi: "Công ty có biết dữ liệu mật được gửi vào gói miễn phí không?"
- Cách xử lý: xin công ty xác nhận **bằng văn bản** phạm vi cho phép (gồm xử lý bởi LLM ngoài: Gemini, Claude). Chuyển bản demo và mọi lần chạy sau sang gói trả phí. Thêm một đoạn "Data handling" ở 4.1 nói đúng sự việc. Nếu công ty chưa cho phép, báo công ty và hai thầy ngay.

### A2. Lời cam đoan và việc dùng công cụ AI (tr. i)
- Declaration ghi "entirely my own original work". Report không có chữ nào về hỗ trợ AI. Lịch sử git có 24/154 commit ghi "Co-Authored-By: Claude", gồm cả commit sửa report. Chính tôi cũng đã sửa nhiều đoạn trong report.
- Câu hỏi: "Em có dùng AI viết code, viết luận văn không?"
- Cách xử lý: hỏi quy định của trường, hỏi hai thầy. Thêm mục "Use of AI tools": dùng công cụ nào, cho việc gì (code, test, soạn câu hỏi, chấm, biên tập), bạn kiểm tra lại thế nào. Tập giải thích được từng phần chính của code.

### A3. Phê duyệt đổi proposal (tr. 3, 43, B.4 tr. 8)
- Report ghi "with the supervisor's approval". Theo ghi chú `PROPOSAL_CHANGE_REQUEST.md`, ô phê duyệt và chữ ký còn trống ở lần tôi đọc.
- Cách xử lý: lấy chữ ký trước ngày nộp, của cả hai thầy nếu quy định yêu cầu, rồi sửa thành "supervisors'". Mang bản ký đi bảo vệ.

### A4. Số liệu và mô tả sai, cần sửa
| Chỗ | Đang ghi | Thực tế |
|---|---|---|
| tr. 43, Small samples | "Ten date questions could not be mapped" | Có 10 câu không map được, nhưng **không phải cả 10 là câu date** (bộ có 10 câu date, ít nhất một câu map được; trong 10 câu bị loại có câu loại khác). Sửa: "Ten answerable questions, most of them date questions, ..." và đếm lại theo loại. |
| Abstract (tr. iii–iv) | "CPU-only server", "server CPU" | tr. 21 và README kết quả ghi đo trên **máy desktop i5-12400F**. Sửa thành "CPU-only desktop machine" (câu này có từ lần tôi sửa giọng văn). Rà cả tr. 44 "one CPU-only server" và tr. 40 "not tested on the server". |
| tr. 36, tr. 42 | "the median answer arrives in about 5.7 s" | Đây là **ước tính** (0,32 + 5,4 s), không đo. Thêm "estimated". |

### A5. RQ2 hỏi "correctly attributed" nhưng không có số đo trích dẫn (tr. 3, 24, 42)
- Faithfulness so claim với cả 15 passage, không so với passage được trích. Bằng chứng duy nhất là một người chấm ở mức cả câu trả lời (49/50). Câu trả lời RQ2 ở tr. 42 không nhắc attribution.
- Cách xử lý tối thiểu: thêm vào 7.1: "Attribution was judged only per answer, by one annotator (49 of 50); claim-level citation precision was not measured." Tốt hơn: đo citation precision trên 19 câu đã có, ghi là đo bổ sung.

### A6. Bộ câu hỏi do LLM soạn, tập test dùng lại (tr. 20, 23, 43)
- Đây là điểm yếu phương pháp lớn nhất. Đã khai báo, nhưng khai báo không làm số đo mạnh hơn.
- Report không nói **LLM nào** soạn câu hỏi. Thêm tên mô hình.
- Audit: 8/59 đáp án tham chiếu không được người chấm xác nhận, nhãn không sửa. Chuẩn bị giải thích (giữ nhãn đóng băng để không chỉnh sau khi biết kết quả).
- Cách tốt nhất trong 17 ngày: làm `NEW_HELDOUT_PLAN.md` (68 câu bạn tự viết, chốt commit, chạy một lần) và báo thêm như một đánh giá độc lập, dù số ra sao.

---

## 2. Câu hỏi gần như chắc chắn bị hỏi (mức B)

### B1. "84 nghìn ký tự, 134 chunk, sao không đưa hết vào LLM?" (tr. 20, 30)
Report chưa trả lời. Thêm một đoạn ở 6.2 hoặc 7.3: lý do là phân quyền trước khi chấm, trích dẫn đến dòng, chi phí và mở rộng; **ghi rõ chưa so sánh thực nghiệm với long-context**.

### B2. "Pipeline đầy đủ không hơn naive, vậy đóng góp là gì?" (tr. 29–30, 40)
Trả lời: hơn ở mức truy hồi (khoảng +13 điểm Recall@5 theo ước lượng điểm), có abstention và trích dẫn; ở mức câu trả lời chưa thấy khác biệt trên 19 câu.

### B3. "Re-ranking làm giảm Recall@5 và chiếm 2/3 thời gian, sao vẫn chọn?" (tr. 23, 36, 39)
Trả lời: chọn trên dev (Recall@5 0,868 so với 0,843; MRR 0,791 so với 0,672), và điểm cross-encoder dùng cho abstention. Trên test thì ngược ở Recall@5, bạn không đổi lựa chọn theo test. Lưu ý trên dev hybrid không re-rank có MRR thấp hơn BM25 (0,672 so với 0,687).

### B4. "Sao sigmoid hai lần?" (công thức 3.2 tr. 15, tr. 24)
Đây là lỗi cài đặt đang được viết thành công thức. Biến đổi đơn điệu nên thứ hạng không đổi; τ = 0,51 tương đương xác suất cross-encoder khoảng **0,04**. Thêm câu đó và gọi thẳng là artefact của cài đặt.

### B5. "5/18 câu không trả lời được lọt guardrail thì LLM làm gì?" (tr. 24)
Chưa đo. Chạy 5 câu này, đếm số câu LLM tự nói không đủ thông tin, ghi là đo bổ sung.

### B6. "Tiêu đề nói construction, corpus là tài liệu phần mềm" (bìa, tr. iii, 3, B.4)
RQ1 viết "private construction-project document corpus", còn B.4 nói đã đổi sang tài liệu hệ thống đặt vật tư. Thêm ở 1.4 một câu định nghĩa: corpus là tài liệu kỹ thuật của hệ thống đặt vật tư xây dựng, không phải hồ sơ dự án thi công.

### B7. "Đóng góp là kiến trúc hay thực nghiệm?" (tr. 4 và tr. 7 mâu thuẫn)
1.5 ghi đóng góp (1) là "modular RAG architecture"; 2.5 ghi "empirical rather than architectural". Chọn một cách nói.

### B8. Related Work mỏng (tr. 5–7)
3 trang, 16 tài liệu (đã kiểm DOI: cả 16 đều phân giải được, đúng tiêu đề và tác giả đầu). Thiếu: đánh giá đa ngôn ngữ/tiếng Việt, truy hồi bảng tính, long-context so với RAG, độ tin cậy của LLM-as-judge, hệ thống RAG doanh nghiệp. Thêm 8–10 bài bạn **đã đọc**, và so định tính với 2–3 công trình gần nhất.

### B9. "RAGAs" nhưng không chạy thư viện RAGAs (tr. 3, 25, B.3)
Ghi một lần cho rõ: dùng định nghĩa của RAGAs, judge tự cài đặt, không phải thư viện. Câu "avoids a judge that shares the generator's training" (tr. 25) nói quá; sửa thành "reduces the risk of shared bias".

### B10. Mẫu sinh câu trả lời nhỏ và không ngẫu nhiên (tr. 25)
19 câu là các dòng đầu, không có multi-turn; relevancy dao động 0,767–0,820 giữa các lần chấm. Nếu còn quota (gói trả phí), chạy đủ 59 câu và báo là đo bổ sung.

### B11. Chấm bởi một người (tr. 30–31, A.1)
100% đúng, 31/31 ở vòng hai: dễ bị cho là chấm dễ dãi. "Blind" chỉ là blind với phán quyết của LLM vì chỉ có một cấu hình. Người chấm cũng là người audit nhãn. Chuẩn bị nói quan hệ giữa bạn và người chấm. Nếu kịp, mời người thứ hai chấm 20 câu để có κ.

### B12. Trạng thái "Met" ở B.3, B.5 và 7.2 (tr. 43, phụ lục tr. 7, 9)
- O4 "Met": tải đồng thời đo **không có LLM, không có HTTP, không tính dựng lại BM25**, nên không phải end-to-end. Ghi "Met, end-to-end under load estimated".
- "Met after later change" (context precision) và "Met after the evaluation" (coverage): hội đồng sẽ coi là đổi trạng thái hậu kiểm. Ghi "Not met at evaluation; met after a later change".
- O3 và RQ3: answer-level cho rewriting và re-ranker chưa đo, nên RQ3 chỉ trả lời một phần. Nói thẳng ở 7.1.

### B13. Bảo mật (tr. 33–35, 40)
- Chương này liệt kê TLS bị tắt, XML parser không an toàn, mật khẩu mặc định, nhưng **không nói ba lỗi này đã sửa** (commit `a808d8e` trên `origin/main`). Kiểm lại rồi thêm một câu; đây là điểm đang bỏ phí.
- Chạy lại `pip-audit` và `npm audit fix` cho dev dependencies, ghi ngày.
- Câu hỏi: "Trước khi vá, dữ liệu mật trên server có bị truy cập không?" Kiểm access log trước khi trả lời.

### B14. Tiếng Việt, tiếng Nhật không tách từ (tr. 12–13)
Chuỗi tiếng Nhật không dấu cách là một token, trong khi đóng góp nhấn corpus đa ngôn ngữ. Trả lời: dense bù phần này, chưa đo riêng; ghi vào future work.

### B15. Truy vết số liệu (tr. 4, 22)
1.5 nói headline truy được về file metrics, nhưng các đo bổ sung (context precision, naive, prompt, 43 câu, follow-up) không công bố. File metrics ghi `"git": "unknown"`. README trong `eval/results/phase3_2026-11-21/` còn trỏ số bảng cũ (Table 5.2…), nên sửa. Giữ repo **private**: `queries_silver.jsonl` chứa trích đoạn nguyên văn, gồm 26 câu từ tài liệu confidential.

---

## 3. Theo trang (phần trình bày và lỗi nhỏ, mức C)

| Trang | Vấn đề | Sửa |
|---|---|---|
| Bìa | Không có loại văn bản (capstone/thesis, ngành), không có địa danh, năm | Đối chiếu mẫu bìa của trường |
| i | Chưa có chữ ký | Ký bản in |
| ii | Nêu tên người chấm và công ty | Xin phép; công ty chủ tài liệu hiện ẩn tên nhưng người chấm làm "tại công ty viết spec" |
| iii–iv | Abstract tràn 2 trang, dày số | Cắt còn 1 trang, bỏ câu so GPU laptop |
| 3 | O1 không đo được nên "SMART" dễ bị bắt bẻ | Chuẩn bị tiêu chí kiểm tra của O1 |
| 6 | `s_top(q)` xuất hiện trước khi định nghĩa | Trỏ tới công thức 3.2 |
| 12 | BM25 dựng lại mỗi request ở bản đánh giá | Chuẩn bị trả lời (đã thêm cache sau) |
| 15 | Bước follow-up nằm trong thiết kế nhưng số chính đo khi chưa có | Giữ câu khai báo, nói được khi trình bày |
| 18–19 | "protocol:" cuối tr. 18, code sang tr. 19 | Giữ chung một trang |
| 19 | Listing 3.1: chú thích `# Okapi BM25`, `# bge-m3` bị gãy dòng | Rút ngắn chú thích |
| viii, 18 | Danh mục ghi "main tables", caption ghi "ingestion and retrieval tables" | Thống nhất |
| 23 | P95 re-rank 27,1 s, tr. 37 là 38,0 s, tr. 29 là 21,8 s | Thuộc ba lần đo khác nhau; chuẩn bị giải thích |
| 31, 41, 45 | Trang chỉ còn vài dòng | Dàn lại đoạn |
| 33–35 | 5.2 dài, nhiều chi tiết lỗ hổng | Chuyển thành bảng trước/sau |
| 35–36 | Ảnh giao diện chữ rất nhỏ; Figure 5.3 không được nhắc trong bài | Cắt sát hơn, thêm "(Figure 5.3)"; xin phép công ty cho ảnh có nội dung spec |
| 42–45 | Không có đoạn kết luận tổng | Thêm 4–5 câu: làm được gì, khuyến nghị dùng cấu hình nào |
| References | Trích dẫn tác giả–năm nhưng danh mục kiểu IEEE | Đổi thành "Chen, J. et al. (2024). ..." |

---

## 4. Thứ tự làm trong 17 ngày

1. Ngày 1–2: A1 (hỏi công ty), A2 (hỏi trường và thầy), A3 (chữ ký).
2. Ngày 2–3: sửa chữ: A4, A5, B4, B6, B7, B9, B12, B13, mục 3.
3. Ngày 4–10: đo thêm: tập 68 câu tự viết (A6), 5 câu lọt guardrail (B5), citation precision (A5), người chấm thứ hai (B11).
4. Ngày 11–17: cập nhật slide (thầy thứ hai, số mới), tập trả lời B1–B3.

Mọi số đo mới phải ghi là đo sau đánh giá chính; không thay số cũ.

**Chưa kiểm:** chưa tính lại số liệu từ dữ liệu thô, chưa chạy test hay `npm audit`, chưa xem slide.
