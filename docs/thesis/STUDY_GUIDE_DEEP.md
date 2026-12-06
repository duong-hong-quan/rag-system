# Tài liệu ôn bảo vệ — BẢN SÂU

> **Cập nhật 2026-12-06 — số liệu cuối.** Kết quả chính nay lấy từ tập 68 câu tự viết (52 câu có đáp án, chấm một lần): Recall@5 0.860, MRR 0.770 (BM25 0.755 / 0.646; +10.5 điểm Recall@5, khoảng tin cậy [0.5; 21.4]); từ chối đúng 13/16, từ chối nhầm 1/52; faithfulness 0.988, answer relevancy 0.760, context precision 0.764; tác giả chấm 47/52 đúng, trích dẫn hỗ trợ 51/54. Các số 0.866 / 0.789 / 0.957 / 0.820 / 0.794 / 72% ở phần dưới là kết quả trên tập silver (194 câu) dùng để phát triển hệ thống, không còn là số chính. Nguồn: report mục 4.3 và eval/results/author_test_2026-12-06/.

Bổ sung cho `STUDY_GUIDE.md` (bản tổng quan). Bản này đi sâu vào: **(A) lý thuyết nền tảng**, **(B) code từng khối kèm ví dụ số**, **(C) thống kê và kiểm chứng số liệu**, **(D) kế hoạch so với thực tế**, **(E) câu hỏi nâng cao**, **(F) cách trả lời câu hỏi liêm chính**, **(G) việc cần làm trước ngày bảo vệ**.

Nguồn: `docs/thesis/report.tex` (**bản mới nhất, cập nhật 2026-12-06**), code `main` (số liệu coverage/bảo mật đo tại commit `7474104`; số liệu truy hồi/sinh đo tại `38e3d33`), proposal gốc và proposal sửa, và kiểm chứng đối chiếu số liệu với `eval/results/phase3_2026-11-21/*.json`. Chỗ nào là **suy luận** thì được ghi rõ là suy luận; chỗ nào đã **kiểm chứng** bằng cách chạy/đọc trực tiếp thì ghi là đã kiểm chứng. Mình chưa chạy lại hệ thống với dữ liệu thật; một phần ghi chú code do đọc tĩnh (không chạy được vì thiếu phụ thuộc ở môi trường đọc).

## 0. Mười điều bạn phải nắm chắc nhất (nếu chỉ đọc một trang)

1. **Đóng góp thật là chẩn đoán** 3 lỗi cấu hình (encoder cắt 66% chunk; `ts_rank` không phải BM25 trộn cùng trọng số; xlsx index qua PDF) chứ không phải thuật toán mới.
2. **Số liệu khớp dữ liệu gốc** (đã đối chiếu từng bảng ở bản 11/2026; các số mới của tháng 12 lấy từ báo cáo hiện hành); một số **diễn đạt** cũ đã được sửa (§B.6, §C.5).
3. **Kết quả chính:** Recall@5 0.866, MRR 0.789 (đạt ngưỡng ở ước lượng điểm); hơn BM25 chỉ +1.8 điểm = **1 câu trên 56**, p = 0.81; re-rank tăng MRR, giảm Recall@5. Sinh: faithfulness 0.957 (đạt), relevancy 0.820 (19 câu) và **0.781 (43 câu, không đạt)**, context precision **0.794 (dưới 0.80)**; người chấm 49/50 (98%).
4. **Mẫu nhỏ ⇒ công suất thấp:** chênh nhỏ nhất phát hiện được ≈ 9–15 điểm; mọi so sánh gần nhau đều "không phân biệt được".
5. **Nhãn silver** (LLM soạn, máy kiểm nguyên văn, 1 người + 1 LLM audit); 16/59 câu test dùng chung evidence với câu dev ⇒ test hơi lạc quan.
6. **Từ chối:** τ = 0.51 ⇔ xác suất cross-encoder ≈ 0.04 (sigmoid kép); chọn bằng F1 với ràng buộc ≥ 90% câu trả lời được vẫn trả lời — ràng buộc chỉ qua nhờ **một** câu.
7. **Lọc quyền trước khi chấm điểm** là đóng góp thiết kế. Lỗ hổng `x-access-tags` và các endpoint ngoài truy hồi **đã được sửa và deploy ngày 04/12** (header chỉ thu hẹp quyền; kiểm tra thành viên dự án và hội thoại); chưa có audit độc lập.
8. **Trích dẫn tới ô Excel** nhờ IR + locator tính một lần lúc ingest; UI tô sáng vùng dòng trên bảng gốc.
9. **Đã có số liệu muộn:** prompt-injection 0/12 (mẫu hẹp, 1 câu hỏi, model khác); thử prompt chỉ đạt relevancy +0.028 và không đổi prompt. **Vẫn không có:** verifier trích dẫn (tắt mặc định), ablation từng tầng mức câu trả lời, LLM rewriter. **Chưa cài:** chunking phân cấp, ColBERT, Ollama.
10. **Người chấm:** báo cáo nay ghi rõ một kỹ sư ở công ty chủ tài liệu, không tham gia xây hệ thống, chấm 50 câu (19 + 31). Tên biến `author` trong script vẫn còn: chuẩn bị giải thích (§C.6).


## PHẦN A. NỀN TẢNG LÝ THUYẾT SÂU (để trả lời "tại sao" chứ không chỉ "là gì")

### A.1 RAG và vị trí của luận văn trong tài liệu

- **RAG gốc (Lewis et al., NeurIPS 2020):** retriever DPR (dual encoder) + generator BART, huấn luyện **end-to-end** trên quy mô Wikipedia, "marginalize" xác suất sinh qua top-k tài liệu (hai biến thể RAG-Sequence: một tài liệu cho cả chuỗi; RAG-Token: mỗi token có thể dựa tài liệu khác). Luận văn **không** huấn luyện gì: ráp các thành phần có sẵn (BM25, bge-m3, bge-reranker, LLM đóng) và chỉ chỉnh tham số trộn. Đây là thiết lập thực tế của một tổ chức nhỏ không có dữ liệu nhãn để fine-tune; nói rõ điều này khi hỏi "đóng góp học thuật".
- **Phân loại Gao et al. (2023):** *Naive RAG* (index → retrieve → generate), *Advanced RAG* (thêm xử lý trước truy hồi như viết lại truy vấn và sau truy hồi như re-rank), *Modular RAG* (các module hoán đổi được, có thể có routing/điều kiện). Hệ thống này là Modular: retriever/reranker/rewriter/LLM là các Protocol, có nhánh điều kiện (guardrail từ chối, intent → thay k).
- **Hai câu hỏi nghiên cứu thật sự của luận văn:** (1) Với corpus nhỏ, hỗn ngữ, nhiều bảng, "công thức mặc định" của RAG có còn đúng không? (2) Từng khối góp bao nhiêu? Câu trả lời của luận văn: *mặc định không đúng*; ba quyết định cấu hình quan trọng hơn bản thân việc "có hybrid hay không".

### A.2 Truy hồi từ vựng: từ Probabilistic Relevance Framework đến BM25

- **Khung xác suất (Robertson & Zaragoza 2009):** xếp hạng tài liệu theo xác suất liên quan P(R=1 | d, q). Với mô hình nhị phân độc lập (BIM), mỗi từ q_i đóng góp trọng số Robertson–Spärck Jones: `w_i = log[ p_i(1−u_i) / (u_i(1−p_i)) ]`, trong đó p_i = P(từ xuất hiện | liên quan), u_i = P(từ xuất hiện | không liên quan). Khi **không có thông tin liên quan** (trường hợp của ta: không có nhãn lúc truy vấn), xấp xỉ u_i ≈ n_i/N và p_i = 0.5 cho ra dạng IDF: `w_i ≈ log[(N − n_i + 0.5)/(n_i + 0.5)]`.
- **Từ BIM sang BM25:** BIM chỉ xét có/không có từ. BM25 thêm hai ý: (a) **tần suất từ bão hoà** — xấp xỉ mô hình "2-Poisson/eliteness": thêm lần xuất hiện thứ 10 của một từ ít giá trị hơn lần thứ 2; hàm `f(k1+1)/(f+k1)` tiến tới trần `k1+1`; (b) **chuẩn hoá độ dài**: văn bản dài có nhiều từ hơn chỉ vì dài, nên mẫu số có `K = k1·(1 − b + b·|D|/avgdl)`. `b = 0` tắt chuẩn hoá độ dài, `b = 1` chuẩn hoá hoàn toàn.
- **Điều cần biết về cài đặt thực tế (đã kiểm tra mã nguồn thư viện đang dùng):** `rank_bm25.BM25Okapi` dùng **k1 = 1.5, b = 0.75, epsilon = 0.25** (mã của luận văn gọi `BM25Okapi(corpus)` không đổi tham số). IDF trong thư viện là `ln(N − n + 0.5) − ln(n + 0.5)` (**không** có "+1" như công thức báo cáo, kiểu Lucene) và, nếu IDF âm (từ có mặt ở > 50% chunk), được **thay bằng `epsilon × IDF trung bình`**. Báo cáo (công thức 2.1–2.2) viết IDF có "+1" và nói k1 ≈ 1.2: đó là mô tả lý thuyết/Lucene, không đúng từng chi tiết với thư viện dùng. Cách nói an toàn khi bị hỏi: "Công thức là dạng chuẩn của BM25; cài đặt dùng `rank_bm25` với tham số mặc định k1 = 1.5, b = 0.75 và sàn IDF epsilon = 0.25; không tinh chỉnh". Đề xuất sửa báo cáo cho khớp.
- **Vì sao BM25 mạnh với corpus này:** mã định danh (`SCREEN-007`), nhãn UI, tên trường, giá trị cụ thể — những token hiếm, IDF cao, khớp **nguyên văn**. BM25 không có khái niệm đồng nghĩa nhưng người dùng (kỹ sư bảo trì) thường nhắc đúng từ trong tài liệu.
- **Giới hạn thật sự:** (i) vocabulary mismatch; (ii) tokenizer `\w+` coi một chuỗi chữ Nhật không có dấu cách là **một token** (suy luận từ regex: kanji/kana đều là ký tự `\w`), nên BM25 chỉ khớp được nguyên cụm nhãn Nhật đứng riêng, không khớp từng phần; (iii) không tách từ ghép tiếng Việt ("công việc" bị tách thành "công", "việc"). Các điểm này là lý do hợp lý để dense bổ sung.
- **PostgreSQL FTS khác BM25 ở đâu:** `ts_rank_cd` đo **mật độ phủ** (cover density) từ truy vấn trong tài liệu, không có IDF theo kho tài liệu và không có chuẩn hoá độ dài kiểu BM25; cấu hình `simple` không bỏ dấu, không stem. Khác biệt này giải thích vì sao FTS thấp hơn BM25 10–15 điểm.

### A.3 Truy hồi dày (dense): bi-encoder, huấn luyện và giới hạn

- **DPR (Karpukhin et al. 2020):** hai encoder (BERT) cho câu hỏi và đoạn; điểm = tích vô hướng. Huấn luyện bằng **hàm mất mát NLL tương phản**: với mỗi câu hỏi q có đoạn dương p⁺ và các đoạn âm p⁻_j, `L = −log [ exp(sim(q,p⁺)) / (exp(sim(q,p⁺)) + Σ_j exp(sim(q,p⁻_j))) ]`. Âm tính lấy **trong batch** (rẻ, hiệu quả) và **hard negatives** từ BM25 (khó, nâng chất lượng). Ý nghĩa với luận văn: dense được huấn luyện trên hỏi–đáp mở (Wikipedia); corpus này là tài liệu đặc thù hỗn ngữ nên không có đảm bảo chuyển giao → cần đo.
- **Sentence-BERT (Reimers & Gurevych 2019):** encoder siamese để có vector câu so cosine nhanh (thay vì phải đưa cặp qua BERT). Thư viện `sentence-transformers` trong code là hậu duệ trực tiếp.
- **BGE-M3 (Chen et al. 2024):** dựa trên XLM-RoBERTa (khoảng 568 triệu tham số), vector 1024 chiều, **hơn 100 ngôn ngữ**, đầu vào tới **8192 token**, "3 M": Multi-Linguality, Multi-Functionality (dense + sparse + multi-vector/ColBERT trong một mô hình), Multi-Granularity (câu đến tài liệu dài); huấn luyện bằng **self-knowledge distillation** (kết hợp điểm của ba chế độ làm tín hiệu giảng dạy). Luận văn chỉ dùng chế độ **dense**.
- **Vì sao cosine + chuẩn hoá:** `normalize_embeddings=True` đưa vector về độ dài 1, khi đó cosine = tích vô hướng = `1 − khoảng cách cosine` (pgvector `<=>`). Đây là lý do `DenseRetriever` trả `1 − distance`.
- **Cắt cụt (truncation) — cơ chế của lỗi (i):** transformer có độ dài tối đa; phần vượt bị bỏ. MiniLM-L6 (huấn luyện chủ yếu tiếng Anh) cắt ở 256 word-piece; mà văn bản tiếng Việt/Nhật bị tách thành **nhiều word-piece hơn** (tokenizer ít bao phủ), nên 66% chunk bị cắt; phần đuôi — nơi thường có các hàng bảng cuối — **không được biểu diễn**. bge-m3 (8192) loại bỏ vấn đề.
- **Điểm yếu cố hữu của dense:** khớp định danh/số chính xác kém; điểm cosine không có thang tuyệt đối (một cặp "liên quan" có thể 0.5 ở mô hình này, 0.8 ở mô hình khác) → không dùng thẳng làm "độ tin cậy" (đó là lý do guardrail dùng điểm cross-encoder).

### A.4 HNSW (Malkov & Yashunin 2020) và pgvector

- **Ý tưởng:** đồ thị "small-world" **nhiều tầng** như skip list. Mỗi vector được gán tầng cao nhất ℓ = ⌊−ln(U)·m_L⌋ với U ~ Uniform(0,1], `m_L = 1/ln(M)` → số nút giảm theo cấp số nhân ở các tầng trên. **Tìm kiếm:** bắt đầu ở nút vào tầng trên cùng, tham lam đi tới láng giềng gần nhất với truy vấn, xuống tầng dưới, lặp lại; ở tầng 0 dùng danh sách ứng viên kích thước `ef` (`ef_search`) để mở rộng. Độ phức tạp trung bình ≈ O(log N).
- **Tham số:** `M` (số cạnh tối đa mỗi nút/tầng; tầng 0 thường 2M) = 16 trong migration 0018; `ef_construction` = 64 (độ rộng ứng viên khi **chèn** → chất lượng đồ thị); `ef_search` (lúc truy vấn; pgvector mặc định 40) quyết định đánh đổi recall–tốc độ. Chọn láng giềng dùng **heuristic** (ưu tiên cạnh đa dạng hướng, không chỉ gần nhất) để tránh các cụm dính.
- **Vì sao đây là bài toán với bộ lọc:** HNSW là **tìm gần đúng toàn cục rồi lọc** (post-filter *bên trong chỉ mục*). Nếu bộ lọc (`access_tag`, `project_id`) loại phần lớn các nút ứng viên thì số kết quả còn lại < top_k, hoặc bỏ sót láng giềng thật. pgvector ≥ 0.8 có **iterative index scan** (`hnsw.iterative_scan` = `off`/`strict_order`/`relaxed_order`): tiếp tục duyệt thêm cho tới khi đủ kết quả hoặc chạm `hnsw.max_scan_tuples` (mặc định 20 000). `strict_order` giữ đúng thứ tự khoảng cách, `relaxed_order` nhanh hơn nhưng có thể sai thứ tự nhẹ. Luận văn dùng `strict_order` (`SET LOCAL` chỉ trong giao dịch hiện tại).
- **Phân biệt hai loại "lọc":** lọc **bảo mật** trong SQL là *điều kiện của truy vấn* (chunk cấm không bao giờ vào kết quả — đúng ngữ nghĩa); còn hiệu năng của ANN dưới bộ lọc là chuyện *recall của chỉ mục*, được xử lý bằng iterative scan. Khi bị hỏi "lọc quyền có làm ANN kém chính xác không": ngữ nghĩa bảo mật không bị ảnh hưởng, chỉ có nguy cơ thiếu kết quả/độ phủ ANN, và đã giảm thiểu.
- **IVFFlat (so sánh):** chia không gian thành `lists` ô bằng k-means; truy vấn chỉ duyệt `probes` ô gần nhất. Dựng trên bảng gần rỗng thì ô vô nghĩa; `probes = 1` mặc định cộng bộ lọc → trả ít kết quả. HNSW không cần "huấn luyện" nên phù hợp corpus nhỏ, hay đổi.
- **Với corpus 32 đơn vị:** quét tuần tự mới là kế hoạch thực tế (planner tự chọn) — chỉ mục có ý nghĩa khi corpus lớn; việc dùng HNSW là để hệ thống không "gãy" khi mở rộng (có ghi trong README kết quả).

### A.5 Hợp nhất xếp hạng: RRF và vì sao không cộng điểm

- **Vấn đề:** BM25 ∈ [0, ∞) phụ thuộc kho và độ dài truy vấn; cosine ∈ [−1,1]. Cộng/nhân trực tiếp là vô nghĩa; chuẩn hoá min–max nhạy với outlier và với danh sách ngắn.
- **RRF (Cormack, Clarke, Büttcher 2009):** `RRF(d) = Σ 1/(k + r_m(d))`, **chỉ phụ thuộc hạng**. k = 60 là giá trị mà tác giả chọn **thực nghiệm** (trên TREC) và thấy ổn định; không chứng minh tối ưu.
- **Vai trò của k:** tỉ lệ đóng góp giữa hạng 1 và hạng r là `(k + r)/(k + 1)`. k = 60: hạng 1 chỉ lớn hơn hạng 10 khoảng 1.15 lần (rất "phẳng" — thưởng sự *đồng thuận* của nhiều danh sách hơn là vị trí đầu). k = 20: lớn hơn 1.43 lần, hạng đầu nổi hơn. Với corpus nhỏ mà BM25 thường đã đúng ở hạng 1–2, k nhỏ hợp lý; đó là điều sweep trên dev xác nhận (k = 20).
- **Trọng số `w_m`:** RRF gốc là đối xứng; luận văn thêm trọng số (một mở rộng thường gặp). `w_dense = 0.5` nghĩa là một chunk hạng 1 ở dense chỉ đóng góp 0.5/21 ≈ 1/42, bằng đóng góp của một chunk hạng **22** ở BM25 (vì 1/(20 + 22) = 1/42). Tức dense chủ yếu **phá hoà và bổ sung** chunk mà BM25 xếp thấp, thay vì lấn át.
- **Tính chất để nói:** (1) không cần hiệu chuẩn điểm; (2) chunk chỉ xuất hiện ở một danh sách vẫn được tính (khác phép giao); (3) điểm tối đa `(Σw)/(k+1)` cho phép chuẩn hoá về [0,1] để làm "confidence" khi không có re-rank; (4) điểm RRF **không phải xác suất**, chỉ so sánh tương đối.

### A.6 Cross-encoder và re-ranking

- **Mô hình hoá:** `Score(q,d) = σ(W · Transformer([CLS] q [SEP] d [SEP]))` — monoBERT (Nogueira & Cho 2019): BERT đọc cặp, đầu phân loại tuyến tính trên [CLS], huấn luyện **pointwise** (nhị phân liên quan/không) trên MS MARCO; sau đó là nhiều biến thể ("bag of tricks" Pradeep et al. 2022).
- **Vì sao chính xác hơn bi-encoder:** *cross-attention đầy đủ* giữa token hỏi và token đoạn (bắt phủ định, số, thứ tự, mối quan hệ) mà bi-encoder phải nén vào một vector cố định trước khi biết câu hỏi.
- **Vì sao không dùng cho cả kho:** không tiền tính được (phải chạy cho **từng cặp** mỗi lần hỏi) → chi phí ∝ số ứng viên × độ dài² (attention). Với 20 cặp × 512 token trên CPU ≈ 20 giây; đây là cơ chế của kết quả độ trễ.
- **`bge-reranker-v2-m3`:** cross-encoder đa ngữ khởi tạo từ bge-m3, nhận đầu vào dài; `CrossEncoder.predict` mặc định áp **sigmoid** cho mô hình một nhãn → đầu ra là xác suất trong [0,1] (đúng như chú thích trong `config.py`).
- **Re-rank làm Recall@5 giảm nhưng MRR tăng — giải thích cơ chế:** re-rank là phép **hoán vị** 20 phần tử đầu; không thêm tài liệu mới. Nó cải thiện *vị trí* của chunk đúng nhất (MRR) nhưng với câu cần nhiều chunk, nó có thể đẩy chunk phụ ra ngoài top 5 (Recall@5 giảm). Thước đo nào "đúng" tuỳ generator nhận mấy chunk (ở đây 15, lớn hơn 5) → vì thế Recall@5 không phải thước đo cuối.
- **Vì sao mô hình tiếng Anh và mô hình nhỏ làm kém:** miền và ngôn ngữ lệch; mMiniLM nhỏ không đủ năng lực cho văn bản bảng; chỉ mô hình lớn đa ngữ tận dụng được cross-attention.

### A.7 Từ chối (abstention) như bài toán phân loại có chọn lọc

- Đây là **selective prediction**: hệ thống chọn "phủ" (coverage) bao nhiêu câu để trả lời; từ chối làm giảm rủi ro nhưng cũng giảm tiện ích. Hai đại lượng: *abstention recall* (trong số câu không trả lời được, từ chối đúng bao nhiêu) và *answered recall* (trong số câu trả lời được, vẫn trả lời bao nhiêu).
- **Tín hiệu:** điểm cross-encoder của đoạn đứng đầu `s_top`; không phải xác suất "câu hỏi có đáp án" mà là xác suất "đoạn này liên quan" → chỉ là proxy. Hạn chế: câu hỏi liên quan chủ đề nhưng thiếu chi tiết ("hệ thống có SMTP không?") vẫn có đoạn rất liên quan nên không bị chặn (đúng chỗ 5/18 câu không trả lời được lọt qua).
- **Chọn τ:** quét lưới, tối đa F1 với ràng buộc answered recall ≥ 0.9 (lựa chọn *vận hành*: ưu tiên không từ chối quá tay). Có thể bổ sung AUROC của `s_top` để tách bạch khả năng phân biệt khỏi lựa chọn ngưỡng (xem ghi chú đánh giá).
- **Hai sigmoid:** vì `predict` đã là xác suất p ∈ [0,1], bọc `σ(p)` nén vào [0.5, 0.731] (σ(0) = 0.5, σ(1) = 0.731). Đơn điệu nên **không đổi thứ tự**, chỉ làm thang khó đọc: τ = 0.51 ⇔ p ≈ ln(0.51/0.49) ≈ 0.04.

### A.8 Sinh có căn cứ, trích dẫn và bảo mật prompt

- **ALCE (Gao et al. 2023):** LLM được yêu cầu trích nguồn thường trích **sai** (đoạn trích không hỗ trợ câu). Đánh giá bằng *citation recall* (câu được hỗ trợ đầy đủ bởi nguồn trích) và *citation precision* (mỗi nguồn trích có thật sự cần). Verifier của luận văn đo gần với *unsupported rate* và *citation precision* theo ý này.
- **Chain-of-Verification (Dhuliawala et al. 2024):** mô hình tự lập câu hỏi kiểm chứng, trả lời độc lập rồi sửa bản nháp. Luận văn **không** làm CoVe: kiểm chứng ở đây là *hậu kiểm bên ngoài* (lexical hoặc LLM-judge), mặc định tắt.
- **Indirect prompt injection:** văn bản trong tài liệu (dữ liệu không đáng tin) chứa lệnh nhắm vào LLM. Giảm thiểu: khung prompt tách "chỉ thị" khỏi "nguồn" và tuyên bố nguồn không phải chỉ thị; không phải đảm bảo (LLM vẫn có thể bị lừa) — vì vậy cần đo tỉ lệ tấn công (công cụ có, số liệu chưa có).
- **Trích dẫn bằng số `[n]`:** mô hình chỉ phải chọn chỉ số, hệ thống tra ngược chunk/locator → tránh việc LLM bịa tên file/trang; đổi lại phải xử lý chuẩn hoá marker và lọc số ngoài phạm vi.

### A.9 Truy hồi nhận biết quyền: mô hình đe doạ

- **Mô hình truy cập:** hai thuộc tính trên mỗi chunk — `project_id` (đa người thuê/tenant) và `access_tag` (mức phân loại). Người gọi có tập tag cho phép theo vai trò + tư cách thành viên dự án. Đây là kiểm soát truy cập **dựa trên thuộc tính** đơn giản (ABAC thu gọn), nhúng vào truy vấn.
- **Kẻ tấn công & kênh rò rỉ:** (a) *nội dung* (trả về chunk cấm) — bị chặn tuyệt đối bởi `WHERE`; (b) *xếp hạng* (sự có mặt của chunk cấm làm đổi thứ hạng chunk cho phép, hoặc làm danh sách rỗng) — chặn bằng pre-filter; (c) *thống kê* (IDF BM25 bị chunk cấm ảnh hưởng, suy ra từ vựng bí mật) — chặn vì chỉ mục BM25 dựng theo phạm vi quyền; (d) *thời gian* (thời gian phản hồi phụ thuộc tài liệu cấm) — **không xử lý**; (e) *LLM bên thứ ba* (passage được phép nhưng gửi ra ngoài) — chỉ giảm thiểu bằng endpoint tự host (chưa có); (f) *cache* — khoá cache theo (project, epoch, tag, câu hỏi chuẩn hoá, lịch sử).
- **Điểm đáng nhấn:** lọc ở tầng truy vấn rẻ và *đúng theo cấu trúc* hơn lọc sau; hạn chế là mỗi lần đổi chính sách phải chắc chắn mọi retriever dùng chung `AccessFilter` (bất biến được tập trung ở một lớp).

### A.10 Chunking cho dữ liệu có cấu trúc

- **Vấn đề:** cửa sổ cố định cắt ngang hàng bảng/câu; chunk mất ngữ cảnh (tên sheet, header cột) nên vừa khó khớp truy vấn vừa khó cho LLM hiểu.
- **Hướng của luận văn (structure-aware):** *đơn vị nguyên vẹn* (hàng bảng, mục), *lặp ngữ cảnh* (prefix sheet/mục/header ở đầu mọi chunk), *lưu toạ độ* (A1 range). Đây là dạng "contextual chunk headers" — đánh đổi: chunk dài hơn một chút, nhưng mỗi chunk tự đủ nghĩa và định vị được.
- **Hierarchical/semantic chunking (Nguyen et al. 2025):** phân đoạn theo độ gần ngữ nghĩa giữa các câu; chưa cài.

### A.11 Đo lường: lý thuyết thống kê cần hiểu

- **Recall@k, MRR** là các thước đo **nhị phân theo từng câu** rồi lấy trung bình ("macro" trên câu hỏi). MRR nhạy với thứ hạng ở đầu; Recall@k chỉ quan tâm có trong top k hay không.
- **Bootstrap percentile:** xấp xỉ phân phối mẫu của trung bình bằng cách *lấy mẫu có hoàn lại* từ chính các điểm câu; CI 95% = phân vị 2.5% và 97.5% của các trung bình bootstrap. Ưu: không giả định phân phối chuẩn; nhược: với n nhỏ (56) CI có thể hơi hẹp/lệch; có biến thể BCa chỉnh lệch nhưng không dùng.
- **Thiết kế ghép cặp (paired):** hai hệ thống chạy trên **cùng câu hỏi** → làm hiệu từng câu rồi bootstrap hiệu. Mạnh hơn so sánh hai CI riêng vì loại bỏ độ khó của từng câu.
- **p-value tự dựng:** `p = 2 × tỉ lệ mẫu bootstrap có hiệu trung bình trái dấu với quan sát` — một xấp xỉ kiểu "bootstrap sign test"; không phải kiểm định giả thuyết không chuẩn (đúng ra phải bootstrap dưới H₀ bằng cách dịch tâm). Nên gọi là *xác suất đảo dấu*, và coi như chỉ báo, không nên diễn giải quá chặt chẽ.
- **So sánh nhiều lần:** 6 arm × nhiều chỉ số mà không hiệu chỉnh đa so sánh; vì hầu hết p > 0.05 nên không ảnh hưởng kết luận (không có cái nào "tuyên bố" thắng), trừ các so sánh p = 0.006 với FTS.
- **Công suất (power):** khi suy ngược độ lệch chuẩn của hiệu theo câu từ các CI đã công bố được SD ≈ 0.24–0.39, nên với n = 56 khoảng chênh nhỏ nhất phát hiện được (độ tin cậy 95%, công suất 80%) là `2.8 × SD/√56` ≈ **9–15 điểm phần trăm**. Vì vậy "+5.4" (≈ 3 câu) hay "+1.8" (≈ 1 câu) *không phân biệt được với 0*, và mục tiêu +10 điểm cũng chỉ ở mép khả năng kiểm định (xem §C.2).
- **Cohen's κ:** hiệu chỉnh đồng thuận ngẫu nhiên; thang diễn giải Landis–Koch: 0.41–0.60 vừa, 0.61–0.80 đáng kể, > 0.80 gần hoàn hảo. **Nghịch lý κ:** khi tần suất nhãn rất lệch, p_e lớn nên κ có thể thấp/âm dù đồng thuận thô cao. Thay thế: đồng thuận thô báo kèm, PABAK, Gwet's AC1. **Fleiss' κ** mở rộng cho > 2 người chấm; **Krippendorff's α** cho dữ liệu thiếu/thang thứ tự.
- **RAGAS:** *faithfulness* = tỉ lệ claim được ngữ cảnh suy ra; *answer relevancy* = cosine trung bình giữa câu hỏi gốc và các câu hỏi sinh ngược từ câu trả lời (đo "đúng trọng tâm", **không** đo đúng sai: một câu trả lời sai nhưng bám câu hỏi vẫn điểm cao); *context precision* = các chunk liên quan có xếp trên không (không dùng trong báo cáo). RAGAS gốc là **LLM-as-judge**; ở luận văn judge là Claude Opus 5.5 làm theo định nghĩa RAGAS (không phải thư viện `ragas`).
- **Thiên lệch LLM-as-judge:** ưu ái câu dài (verbosity bias), ưu ái chính mô hình cùng họ (self-preference), nhạy với thứ tự trình bày. Giảm thiểu ở đây: judge khác nhà cung cấp với generator, quy tắc chấm rõ (claim-level), trường hợp mơ hồ tính là *không hỗ trợ* (thiên về nghiêm); hạn chế: một judge, không kiểm chéo.
- **Trung bình percentile và đồng bằng:** P95 của n mẫu cần **ít nhất ~20 mẫu** để P95 không phải là mẫu lớn nhất; N = 19 cho end-to-end nghĩa là "P95" thực chất ≈ mẫu lớn thứ 1–2 → rất không ổn định. Luận văn có nêu cảnh báo này ở mức mẫu nhỏ.
- **Phân vị không cộng:** P95(A + B) ≠ P95(A) + P95(B) (chỉ đúng khi A và B đồng biến hoàn toàn); nên tổng P95 các giai đoạn chỉ là *chặn trên* nếu các giai đoạn độc lập hoặc không đồng biến.
- **Định luật Little và tải:** với `λ` request/giây và thời gian phục vụ `W`, số request đang xử lý `L = λW`. Hệ thống CPU-bound: tăng worker quá số nhân hiệu dụng làm chậm vì tranh CPU → 10 worker (7.6 req/s) < 5 worker (11.9 req/s).

### A.12 Đặc thù ngôn ngữ (Việt – Nhật – Anh)

- Tiếng Việt: viết có dấu cách giữa **âm tiết**, không phải giữa từ; từ ghép gồm nhiều âm tiết ("công việc"). Chuẩn hoá Unicode: cùng một chữ có thể là dạng tổ hợp (NFD) hay dựng sẵn (NFC) → so khớp từ vựng sai nếu không chuẩn hoá. Code chuẩn hoá **NFC** ở cả chunk (lúc ingest) và truy vấn.
- Tiếng Nhật: không có dấu cách giữa từ; nhãn UI (未発注…) thường đứng riêng trong ô. Mô hình đa ngữ (bge-m3) ánh xạ Nhật–Việt–Anh vào không gian chung nên dense bắt được liên hệ chéo ngôn ngữ mà BM25 không có — một lý do thiết kế lai hợp lý.
- Truy vấn song ngữ: rewriter thêm cặp đồng nghĩa Việt–Anh bằng **từ điển nhỏ viết tay** (login/đăng nhập…), một giải pháp thủ công, hiệu quả với BM25 nhưng không mở rộng được; dense là cách tổng quát hơn.

### A.13 Kỹ thuật phần mềm đáng nói

- **Protocol (structural typing):** `Retriever`, `Reranker`, `QueryRewriter`, `LLMProvider` là `typing.Protocol` → "vịt gõ" có kiểm tra kiểu tĩnh (mypy); hoán đổi cài đặt không cần kế thừa.
- **Async:** FastAPI + SQLAlchemy async; I/O (DB, HTTP LLM) dùng `await`; công việc **CPU-bound** (embedding, cross-encoder, parse xlsx, convert) đẩy sang thread bằng `asyncio.to_thread` để không chặn event loop; `asyncio.gather` chạy BM25 và dense song song.
- **SSE (Server-Sent Events):** một chiều server→client qua HTTP thường, đủ cho stream token và trạng thái; đơn giản hơn WebSocket; tự kết nối lại.
- **Alembic migration + dry-run `upgrade head --sql`:** kiểm tra lược đồ mà không cần DB trong CI.
- **Pydantic discriminated union** cho locator: kiểm tra dữ liệu lưu cũ/hỏng không làm sập render trích dẫn (trả `None`).
- **Cấu hình qua biến môi trường (`RAGAPP_*`, pydantic-settings):** mọi tham số cần hiệu chỉnh nằm một chỗ, tái lập thí nghiệm bằng cờ.

### A.14 Tóm tắt các bài báo trong danh mục tài liệu tham khảo (để trả lời "tài liệu này đóng góp gì cho bạn")

| Tài liệu | Đóng góp then chốt | Dùng ở đâu trong luận văn |
|---|---|---|
| Robertson & Zaragoza 2009 | Khung xác suất, BM25 | Phía từ vựng; baseline RQ1 |
| Karpukhin et al. 2020 (DPR) | Dual-encoder, huấn luyện tương phản | Nền tảng dense |
| Reimers & Gurevych 2019 (SBERT) | Embedding câu siamese | Thư viện sentence-transformers |
| Khattab & Zaharia 2020 (ColBERT) | Late interaction (token-level) | Nêu như phương án thay thế; không cài |
| Johnson et al. 2019 (FAISS) | ANN quy mô lớn | Bối cảnh ANN; luận văn dùng pgvector |
| Malkov & Yashunin 2020 (HNSW) | Đồ thị phân tầng | Chỉ mục vector |
| Chen et al. 2024 (M3-Embedding) | Đa ngữ, dài, đa chức năng | Encoder bge-m3 |
| Cormack et al. 2009 (RRF) | Hợp nhất theo hạng | Hybrid fusion |
| Nogueira & Cho 2019; Pradeep et al. 2022 | Cross-encoder rerank | Re-ranker |
| Ma et al. 2023; Gao et al. 2023 (HyDE) | Viết lại truy vấn / tài liệu giả định | Bối cảnh rewriter (luận văn dùng quy tắc xác định) |
| Gao et al. 2023 (ALCE) | Benchmark trích dẫn | Động cơ cho trích dẫn và verifier |
| Dhuliawala et al. 2024 (CoVe) | Tự kiểm chứng | Nêu để phân biệt (không cài) |
| Es et al. 2024 (RAGAs) | Đánh giá không cần nhãn bằng LLM | Faithfulness/relevancy |
| Jeong & Lee 2025 | Permission-aware RAG | Cơ sở lọc quyền trước chấm điểm |
| Lewis et al. 2020 | RAG gốc | Định nghĩa bài toán |
| Gao et al. 2023 (survey) | Phân loại Naive/Advanced/Modular | Vị trí kiến trúc |
| Nguyen et al. 2025 | Chunking phân cấp | Hướng tương lai |

**Lưu ý về chuẩn trích dẫn của bạn:** hai mục trong danh mục chỉ có nguồn arXiv (Gao et al. survey 2312.10997 và Nogueira & Cho 1901.04085) và Lewis et al. dùng DOI arXiv (bài NeurIPS không có DOI riêng). Nếu quy định của khoa/bạn yêu cầu mọi mục có DOI chính thức, cần thay bản có DOI nhà xuất bản hoặc nêu rõ đây là preprint.


---

## PHẦN B. ĐI SÂU VÀO CODE (theo từng khối, có ví dụ số)

Ký hiệu: `B/` = `backend/src/ragapp/`. Số dòng chỉ để tra nhanh, có thể lệch vài dòng khi code đổi.

### B.1 Ingestion XLSX: từ ô Excel đến chunk có toạ độ

**Vì sao không đọc "bảng ở vị trí cố định".** Spec là tài liệu tự do do con người soạn: bảng bắt đầu ở cột bất kỳ (ví dụ cột H), tiêu đề mục gõ không nhất quán, có ghi chú cạnh bảng, ảnh chụp nằm đè lên ô. `xlsx_layout.py` quét từng dòng từ trên xuống và **phân loại**; mọi Block phát ra có A1 range chính xác.

**Nạp dữ liệu (`_load_rows`):** bỏ ô rỗng và **ô con của vùng merge** (chỉ giữ ô trên-trái nên header merge `N5:Q5` được thấy là một ô tại `N5`); ghi nhận chữ đậm và ô có tô nền. `clean_cell_value`: bool → "TRUE"/"FALSE", số nguyên dạng float → "5", ngày → `YYYY-MM-DD`, chuỗi: bỏ dòng trống, **giữ xuống dòng trong ô**. Sheet ẩn bị bỏ qua. Mở workbook bằng `data_only=True` → ô công thức chưa từng tính lại sẽ rỗng.

**Phân loại dòng (khớp đầu tiên thắng):**
1. *Tiêu đề mục đánh số:* dòng ≤ 2 ô, một ô khớp regex `^\s*(\d+(?:\.\d+)*)\s*[\.\)]?\s*([^\W\d_].{0,58})$` ("2.Action" chuẩn hoá thành "2. Action"); độ sâu theo số chấm. *Dương tính giả (suy luận từ regex):* một câu ngắn bắt đầu bằng số và chữ ("3 users can log in") bị đọc thành tiêu đề.
2. *Cặp khoá–giá trị metadata* (chỉ khi chưa có block nào, tức vài dòng đầu): ô kết thúc bằng ":" kèm ô giá trị → vào `context` (ví dụ `Project name: OPEN EX | Screen name: Login`), lặp ở mọi chunk của sheet. *Tác dụng phụ:* ô lẻ khác trên dòng đó (ví dụ tiêu đề "Test Specification") bị bỏ khỏi chỉ mục.
3. *Caption:* ô đơn ≤ 80 ký tự, không kết thúc ":" mà dòng kế tiếp trông như header → trở thành cấp cuối của `section_path`.
4. *Header bảng* (`_looks_like_header`): sau khi bỏ các ô dẫn đầu là ghi chú ("Sidebar:"), cần ≥ 2 ô, không ô nào quá 40 ký tự/xuống dòng, tối đa một ô số; dòng kế phải "thẳng cột" (có ≥ max(2, nửa số ô) ô trong khoảng cột của header). "Mạnh" nếu có từ khoá cột (`no, stt, id, name, type, status, description, tên, loại, mô tả, ghi chú, 内容, 備考…`) hoặc ≥ nửa số ô đậm/tô nền. Một dòng toàn chữ ≥ 4 cột đứng trước dòng thẳng cột cũng được coi là header dù không có định dạng — **heuristic, không bảo đảm**.
5. Còn lại → `text_buf`; cách một dòng trống thì xả; **mỗi dòng sheet là một Block** để chunker đóng gói lại sau.

**Tiêu thụ bảng (`_consume_table`):** cột = cột các ô header; cột khoá = header có tên thuộc `{no, no., stt, #, id, item id, tt}`; thân bảng tiếp tục khi khoảng cách dòng ≤ 1 dòng trống, không gặp tiêu đề mục, không gặp header mới "mạnh". **Một giá trị thuộc về cột header nằm tại hoặc bên trái nó** (nhờ vậy header merge rộng vẫn thu được ô thân ở các cột nó phủ). **Sửa số thứ tự bị Excel biến thành ngày:** "6.1" gõ vào Excel thành 6 tháng 1; ở cột khoá, ô ngày được viết lại thành `"{ngày}.{tháng}"` → "6.1". Giới hạn: giá trị lưu dạng số thực (ví dụ "6.10" thành 6.1) không khôi phục được. Ô nằm ngoài khoảng cột của bảng (ghi chú bên cạnh) trở thành Block văn bản riêng **độ tin cậy 0.8**.

**Đánh dấu "deprecated":** chỉ theo **tên sheet** (regex `bỏ|deprecated|obsolete|unused|không dùng|old|廃止|削除`), áp cho mọi block của sheet. Không phát hiện gạch ngang chữ, ô tô xám, hàng ẩn, hay chữ "old" nằm trong ô. Một sheet tên "Old customers" sẽ bị gắn nhầm (suy luận).

**Ảnh:** `xlsx_parser.py` đọc trực tiếp file zip (workbook.xml → quan hệ sheet → drawing → `xl/media/*`), neo theo ô trên-trái (đổi từ 0-based sang 1-based), mỗi ảnh là Block loại `image` với `locator.kind = "sheet"`, `range` = ô neo. Không OCR/chú thích ảnh → câu hỏi về nội dung mockup không trả lời được từ text. `ImageLocator` được khai báo nhưng **không bao giờ được tạo**.

**Bảng mục lục sheet (`build_sheet_aliases`):** nếu một bảng có ≥ 3 dòng và một cột chứa ≥ 3 tên sheet khác nhau, các cột còn lại của dòng đó (ví dụ "Screen name: Quản lý Order") được thêm làm ngữ cảnh cho mọi block của sheet được liệt kê → câu hỏi nêu tên màn hình mà không nêu mã `SCREEN-007` vẫn truy ra.

**Đóng gói thành chunk (`StructureAwareChunker`, `max_tokens = 300`, "token" = từ tách bởi khoảng trắng):**
- Prefix lặp ở đầu mọi chunk: `### Sheet: SCREEN-001` / `> **Project name**: OPEN EX | **Screen name**: Login` / `#### 1. Mô tả màn hình`.
- Bảng: `floor = max(300//4, 8) = 75`; `budget = max(300 − từ(prefix) − từ(header), floor)`; xếp **trọn hàng** theo chi phí `từ(hàng) + 1`; một hàng không bao giờ bị cắt (hàng khổng lồ thành chunk quá cỡ riêng). Chi phí không tính ký tự `|` và dòng `---` nên chunk thực tế có thể vượt 300 từ.
- Luồng text/ảnh: `budget = max(300 − từ(prefix), 60)`; locator = hộp bao các A1 range của các block trong chunk.
- `item_key` = khoá đầu–cuối của nhóm hàng: các hàng khoá 1, 6.1, 2 → `"1-2"` (khoá giữa không liệt kê). Chú thích trong `locator.py` ghi "first row" — lệch với code.

**Ví dụ tay (từ fixture test, sheet SCREEN-001):** E1 "Project name:" F1 "OPEN EX" I1 "Screen name:" J1 "Login"; H4 "1. Mô tả màn hình"; G5 "Sidebar:"; H5:J5,N5 = No/Name/Type/Mô tả (đậm); G6 "left note"; H6 = 1, I6 Email, J6 Input, N6 "Email field\nrequired"; H7 = ngày 6/1 → khoá "6.1", I7 Password, J7 Input; H8 = 2, I8 Login, J8 Button. Kết quả (3 chunk):
1. Chunk bảng: `range = H6:N8`, `row_start 6`, `row_end 8`, `header_range = H5:N5`, `item_key = "1-2"`, text: prefix + markdown `| No | Name | Type | Mô tả |` … (ô nhiều dòng thành `<br>`).
2. Chunk ghi chú `G5:G6` độ tin cậy 0.8.
3. Chunk `I12` (mục "2. Action").
Nếu hạ `max_tokens = 30`: prefix 18 từ + header 5 từ → 30−23 = 7 < floor 8 nên `budget = 8`; chi phí hàng 7/4/4 → tách `H6:N6` và `H7:N8` (item_key "6.1-2").

**Chunker cố định (`FixedWindowChunker`)** — chỉ dùng cho DOCX/MD/TXT (và PDF không có block): `size = 384`, `overlap = int(384 × 0.15) = 57`, bước 327. Văn bản một dòng dài: cửa sổ trượt thuần (1000 từ → [0:384], [327:711], [654:1038] = 3 chunk). Nhiều dòng: gom dòng tới khi vượt 384, chồng bằng các dòng cuối ≤ 57 từ (**ít nhất dòng cuối**, nên chunk có thể vượt 384). Có logic mang theo header bảng markdown và dòng `### Sheet:` (phần "di sản" từ thời xlsx được index dạng text). *Lỗi tiềm ẩn (suy luận):* theo dõi header của dòng hiện tại chạy **trước** khi xả chunk cũ → khi gặp header của bảng mới, chunk cũ có thể bị gắn header bảng mới; chưa có test.

**`attach_text_locators`:** PDF → quét `[Page N]` để gán `{kind: page, page_start, page_end}`; còn lại → ngăn xếp heading Markdown (cấp 1–6) → `{kind: section, heading_path}`. Mọi dòng bắt đầu bằng `#` bị coi là heading.

**Chuyển XLSX → PDF (`excel_to_pdf.py`):** để có **bản xem trước** trung thực; chạy ở **mọi** lần ingest xlsx (kể cả chế độ native). Chuẩn bị file (wrap text, tự co dòng, ngang, vừa chiều rộng, A3 nếu > 14 cột), rồi Gotenberg (nếu có `GOTENBERG_URL`) → LibreOffice headless → ReportLab với font Unicode. (Nhắc lại: bản bạn gộp hôm trước làm bước này **không còn chặn** việc index khi lỗi.)

**Điểm báo cáo lệch code (ingestion):**
- *DOCX sinh IR block* (báo cáo §3.2.2): thực tế DOCX **không** sinh block; đi qua `FixedWindowChunker` + locator mục.
- *Upload trùng nội dung là no-op:* chỉ đúng khi truyền `document_id`; upload mới không có `document_id` tạo `Document` mới.
- *`CHUNK_SIZE_TOKENS`/`CHUNK_OVERLAP_RATIO`/`CHUNKING_STRATEGY` là cài đặt "chết"* (không được đọc; chunker dùng giá trị mặc định cùng số trong constructor, nên không sai số nhưng đổi biến môi trường **không có tác dụng**) — báo cáo (bảng cấu hình) liệt kê như tham số điều chỉnh được.
- Báo cáo nói "một Block mỗi vùng sheet"; thực tế ghi chú cạnh bảng là Block mỗi dòng, ảnh nối cuối.

### B.2 Trích dẫn: từ `[n]` đến ô Excel được tô sáng

**Marker.** Regex chấp nhận `[1]`, `[1, 2]`, `[#1]`, `[^1]`, `[#1, #2]` (LLM hay "trôi" giữa các kiểu); không nhận `[1-3]` (prompt cấm). `normalize_answer_markers(text, max_marker)`: viết lại về `[n]`/`[n, m]`, **xoá số ngoài 1..max_marker**, khử trùng lặp; test: `"A [#1]. B [^2]. C [#1, #3]. Out of range [9]. Duplicate [2, 2]."` (max 3) → `"A [1]. B [2]. C [1, 3]. Out of range . Duplicate [2]."`. *Tác dụng phụ:* mọi số trong ngoặc vuông ngoài phạm vi (ví dụ "[2024]") bị xoá; "[3]" trong phạm vi bị coi là trích dẫn.

**Bẫy tên:** `ScoredPassage.document_id` là **id của `DocumentVersion`** (không phải document logic); `CitationOut.document.document_id` mới là id logic, `version_id` là id phiên bản.

**`build_citation`:** snippet (toàn bộ chunk), điểm chuẩn hoá, locator (đã lưu; nếu không có thì đoán bằng regex từ text và gắn cờ `legacy_locator`), `breadcrumb` (dữ liệu thuần: `["SCREEN-004","1. Mô tả màn hình","H13:R13"]`; UI tự bản địa hoá), bảng trích `snippet_table`, cờ: `deprecated`, `legacy_locator`, `low_confidence` (nếu confidence < 0.6 — **không bao giờ xảy ra** vì ingest chỉ sinh 1.0 hoặc 0.8).

**`normalize_score` — chuẩn hoá điểm hiển thị:** `score < 0` hoặc `> 1` → sigmoid; `0 < score ≤ max_rrf (=1.5/21 = 0.0714)` → chia cho `max_rrf` (xem như điểm RRF); còn lại giữ nguyên. *Bẫy (suy luận):* hàm không xét nguồn điểm; xác suất cross-encoder ≤ 0.0714 (ví dụ 0.05) bị coi là RRF và hiển thị 0.70. Chỉ ảnh hưởng đoạn xếp thấp. Điểm hiển thị trên citation (xác suất CE thô) khác `confidence` (sigmoid kép) — hai phép biến đổi khác nhau.

**`map_citations`:** mỗi số marker hợp lệ (1..N) → một citation duy nhất; thêm **trích dẫn ngầm** cho passage có URL ảnh được tái hiện trong câu trả lời; sắp tăng dần theo chỉ số (UI sắp lại theo thứ tự xuất hiện).

**`sheet_grid.py` + endpoint `/documents/{doc}/versions/{ver}/sheet-grid`:** hiển thị cửa sổ **bảng gốc** quanh range được trích (kèm ô merge, tên cột, số dòng) để người đọc đối chiếu với nguồn thay vì đoạn text dựng lại. Workbook tải từ S3, cache LRU 4 workbook; tìm `_used_bounds` thật (vì `max_row` bị phóng đại bởi định dạng); cửa sổ dòng `[r0−padding, r1+padding]`, kéo cả hàng header vào nếu vừa trong 150 dòng; cột phủ toàn bề rộng bảng ± padding; trần 150 dòng × 40 cột.

**Verifier:** (đã nêu §3.10 của tài liệu cơ bản) thêm các chi tiết: claim < 4 từ bị bỏ dù có trích dẫn; một claim được xem *được hỗ trợ* nếu **bất kỳ** đoạn trích nào hỗ trợ (OR) và mỗi đoạn được xét **riêng** → claim cần hai đoạn cùng lúc bị xét là không hỗ trợ; ví dụ test: 3 claim, ngưỡng 0.6 → (True, False, None) → `unsupported_rate = 1/2`, `uncited_rate = 1/3`, `citation_precision = 1/2`. **Trạng thái:** tắt mặc định; khi bật, `summary` đi vào `GenerationResult`/`QueryPipelineResult` nhưng **không** vào sự kiện SSE `done`, `QueryResponse` hay DB; người dùng duy nhất là bộ đánh giá. Vậy "citation verification" trong tiêu đề/từ khoá/chương 2 là *khả năng*, không phải tính năng lộ ra hay có số liệu.

### B.3 Sinh câu trả lời và nhà cung cấp LLM

- `GroundedGenerationService.generate`: guardrail → (từ chối: trả thông báo cố định, không gọi LLM) → `build_prompt` → `provider.complete` → `normalize_answer_markers` → `_verify` (nếu bật) → `map_citations`. `stream_generate` giống, nhưng phát token **thô** ngay khi đến, rồi sau cùng chuẩn hoá toàn văn: văn bản đang stream có thể chứa marker biến thể/ngoài phạm vi mà `done.answer` đã loại. Frontend dung thứ marker biến thể khi hiển thị, rồi thay nội dung bằng `done.answer`.
- **Prompt là một tin nhắn duy nhất** (chỉ thị + nguồn + câu hỏi), không tách vai trò system/user → phòng thủ prompt-injection dựa vào *lời văn*, không phải cô lập cấu trúc.
- **Giới hạn độ dài:** `max_tokens` mặc định Anthropic **1024**, OpenAI/Gemini 4096; service không truyền tham số → cùng prompt, Anthropic bị cắt ngắn hơn.
- **Ngôn ngữ thông báo từ chối:** tiếng Việt nếu câu hỏi chứa từ khoá Việt (khớp **chuỗi con**) hoặc **bất kỳ ký tự non-ASCII**; lỗi nhỏ: từ ngắn như "ai" khớp trong "email", "main", "failed" → câu hỏi tiếng Anh nhận thông báo tiếng Việt.
- **Gemini (`gemini_provider.py`):** dùng SDK OpenAI trỏ tới endpoint tương thích của Google, timeout 60 giây, SDK retry 2; danh sách model = model cấu hình + các model dự phòng (gemini-3-flash-preview, gemini-3.5-flash, gemini-3.5-flash-lite, gemini-flash-latest) **nếu `gemini_fallback=true`** (tắt khi đánh giá để mọi câu trả lời đến từ đúng một model). Mỗi model thử tối đa 2 lần; lỗi tạm thời → ngủ `1.0 + U(0.1, 0.4)` giây rồi thử lại, sau đó chuyển model. **Hệ quả hệ thống (quan sát):** khi mọi model lỗi, provider **trả chuỗi lỗi thân thiện như một câu trả lời** → service coi đó là câu trả lời (không citation, không từ chối), pipeline **cache 600 giây**, router lưu như tin nhắn assistant. Một lỗi 503 tạm thời có thể bị phục vụ lại 10 phút. `stream`: nếu lỗi giữa chừng rồi retry, **yield lại từ đầu** → trùng văn bản (suy luận). Anthropic/OpenAI: ngoại lệ lan lên (HTTP 500 hoặc stream cụt không có `done`).
- **Singleton provider** với `last_model/last_error` dùng chung → chỉ có nghĩa khi chạy tuần tự (đánh giá).

### B.4 Cache và luồng SSE

- **`QueryEmbeddingCache`:** LRU 1024 mục + TTL 3600 giây, khoá = SHA-256 của `"{model}|{câu hỏi chuẩn hoá NFC, casefold}"`, trả bản sao (test đảm bảo sửa danh sách trả về không làm hỏng cache).
- **`TenantScopedQueryCache`:** LRU 512 mục + TTL 600 giây; khoá = SHA-256 của JSON `{p: project, e: epoch dự án, t: tập tag (đã sắp), q: câu hỏi chuẩn hoá, h: 6 lượt hội thoại gần nhất}`. Hit cần **cùng** project, tag, câu hỏi, lịch sử → không rò giữa tenant/quyền (có test). Hai người dùng có cùng ngữ cảnh *dùng chung* một mục (có chủ ý).
- **Vô hiệu bằng "epoch":** `bump_project_epoch` tăng epoch → khoá cũ không còn truy cập được (O(1), không quét); gọi từ ingest, reindex, xoá tài liệu/phiên bản, đồng bộ OpenProject. Khoá **không** chứa cấu hình mô hình/prompt → đổi cấu hình không phản ánh trong 10 phút.
- **Giới hạn:** cache và bộ theo dõi job nằm trong tiến trình → chỉ nhất quán vì Dockerfile chạy **một** worker uvicorn; câu trả lời lỗi và từ chối cũng bị cache.
- **Hợp đồng SSE (`POST /query/stream`):** body `{query (1..2000 ký tự), conversation_id?, project_id?}`; trước khi stream, router tạo/nạp hội thoại, **lưu tin nhắn người dùng và commit**, kiểm quyền, dựng `AccessFilter` (lỗi quyền là lỗi HTTP bình thường, không phải sự kiện SSE). Header: `text/event-stream`, `Cache-Control: no-cache`, `X-Accel-Buffering: no` (nginx), `X-RAG-Cache: HIT|MISS`. Sự kiện:

| `type` | nội dung | khi nào |
|---|---|---|
| `stage` | `stage` ∈ {intent, rewrite, hybrid_retrieval, rerank, generation}, `message` | trước mỗi giai đoạn (không có khi cache trúng) |
| `sources` | **mọi** passage sau re-rank, `marker_index` = thứ tự trong prompt | sau re-rank, trước sinh |
| `token` | `content` | lặp; từ chối: một token chứa cả thông báo |
| `done` | `query_id`, `conversation_id`, `answer` (đã chuẩn hoá), `citations` (chỉ cái được tham chiếu), `abstained`, `confidence`, `cache_hit`, `stage_timings_ms` | cuối |

  Không có sự kiện `error` và không có heartbeat: lỗi sau khi bắt đầu stream làm response kết thúc không có `done`; client giữ văn bản dở dang. Client ngắt giữa chừng → `CancelledError` → không lưu tin nhắn assistant, không ghi cache.
- **Vì sao `fetch` + tự phân tích thay vì `EventSource`:** cần POST body, header tuỳ biến và `AbortController`; `EventSource` chỉ GET.

### B.5 Frontend: từ chuỗi `[n]` đến ô được tô sáng

- `runQueryStream` đọc `response.body` bằng `TextDecoder`, tách khung theo dòng trống; chỉ nhận 4 loại sự kiện; lỗi parse chỉ `console.warn`.
- `prepareAnswerMarkdown` (`modules/citations/markers.ts`): (1) cất mã inline/fenced để `[1]` trong code không bị đụng; (2) bỏ escape; (3) `[#3]`, `[^3]`, `[#1, #2]` → số thuần; (4) nhóm `[3, 13]` → `[3], [13]`; (5) đẩy marker đứng đầu ra sau cú pháp danh sách/heading/bảng để Markdown vẫn parse; (6) gộp dãy marker liền nhau thành **một** liên kết `#citation-1,13`.
- `ReactMarkdown` + `remark-gfm`; thành phần `a` tuỳ biến nhận ra `#citation-...` và render `CitationMarker` (nút nhỏ, `aria-pressed`, popover khi hover/focus).
- Citation mỗi tin nhắn được chuẩn hoá (v1 → v2), khử trùng theo `passage_id` với bản đồ bí danh marker, sắp theo thứ tự xuất hiện trong câu trả lời.
- **Tô sáng vùng bảng:** nếu citation là Excel có locator `sheet` thì `SheetPreview(sheet, range, header_range)` gọi `getSheetGrid` → backend `build_sheet_grid`; client dựng lưới (ô merge là `rowSpan/colSpan`), tô mọi ô trong `range`. Tô sáng ở mức **vùng dòng**, không phải khớp theo từng ô.
- Cơ chế quyết định "hiển thị gì" theo `locator.kind` (`citationRenderers`) → thêm định dạng mới = thêm kind.

### B.6 Các lỗi/lệch code đã tìm thấy (để biết, để sửa hoặc để nói trước)

| # | Vấn đề | Mức độ | Ghi chú |
|---|---|---|---|
| 1 | `x-access-tags` **ghi đè** tag trong JWT (`core/security.py` dòng ~59–62) và khi không có JWT cho phép tag tuỳ ý (~69–77) | **Bảo mật cao** | Người dùng đã xác thực có thể gửi header `x-access-tags: confidential` để nâng quyền xem tài liệu mật (vẫn phải là thành viên dự án). Mâu thuẫn trực tiếp với tuyên bố "permission-aware". Đề xuất: chỉ tin tag từ JWT/DB ở môi trường production; header chỉ cho dev/demo. **Đã vá** (header chỉ thu hẹp; production từ chối khởi động nếu bật header-only); báo cáo nay mô tả ở đoạn *Caller identity*. |
| 2 | Endpoint `sheet-grid` và `media` không có kiểm tra quyền theo request | Bảo mật vừa | Báo cáo nay ghi các endpoint ngoài truy hồi đã yêu cầu đăng nhập, thành viên dự án và tag; deploy 04/12, chỉ kiểm bằng unit test |
| 3 | Lỗi LLM trả như câu trả lời, bị cache 10 phút và lưu DB | Vừa | §B.3 |
| 4 | Cài đặt chunk (`chunk_size_tokens`, `chunk_overlap_ratio`, `chunking_strategy`) không có tác dụng | Thấp | Báo cáo coi là tham số |
| 5 | Verifier không lộ ra SSE/API/DB; cờ `low_confidence` không thể bật | Thấp | Tính năng "chết" |
| 6 | Reindex tải media lên `media/{doc}/…` còn ingest và endpoint dùng `{project}/{doc}/media/…` | Vừa | Ảnh có thể không truy xuất được sau reindex |
| 7 | `normalize_score` nhầm xác suất CE nhỏ thành điểm RRF | Thấp | Chỉ ảnh hưởng hiển thị đoạn xếp thấp |
| 8 | Heuristic ngôn ngữ thông báo từ chối khớp chuỗi con | Thấp | "email" → tiếng Việt |
| 9 | `make_report.py` sẽ `KeyError` với `ragas.json` thật | Thấp | Không ảnh hưởng số liệu |
| 10 | `abstention.py` lưới mặc định bước 0.02 chọn τ = 0.50 (không bao giờ từ chối) trên dữ liệu này | Thấp | Cần lưới 0.005 như đã dùng |
| 11 | Báo cáo: k1 ≈ 1.2 và IDF "+1"; code: k1 = 1.5, IDF kiểu `rank_bm25` có sàn epsilon | Thấp (mô tả) | §A.2 |
| 12 | Báo cáo: "Vietnamese-aware tokenizer"; code không tách từ ghép | Thấp (mô tả) | §A.2 |
| 13 | Báo cáo: K1 = 50; code: 100 ứng viên mỗi retriever rồi cắt còn 50 | Thấp (mô tả) | |
| 14 | Báo cáo: "test chạy một lần"; thực tế có 3 lần chạy test (chỉ cấu hình cuối chạy một lần) | Vừa (diễn đạt) | §C.5 |

> **Cập nhật 2026-12-04:** các dòng 11–14 đã được sửa trong `report.tex` (k1 = 1.5 và IDF của rank_bm25, tokenizer không tách từ tiếng Việt, mỗi retriever lấy 100 ứng viên, test được chấm 3 lần). Lỗ hổng `x-access-tags` đã vá trong `core/security.py`; xem đoạn *Caller identity* ở chương 3.
| 15 | Báo cáo: "mọi gold chunk trong top 50"; file chỉ ghi hạng của gold **đầu tiên** | Thấp (diễn đạt) | §C.5 |

**Khoảng trống kiểm thử (không có unit test cho):** `IngestionPipeline`, nhánh ô merge/ảnh/alias của layout analyzer, `GroundedGenerationService` (stream/abstain/strip), `GeminiProvider.stream`, `markers.ts` và `highlight.ts` ở frontend. Test có: chunker, layout cơ bản, citation mapper, verifier, sheet_grid, cache, guardrail, gemini retry, access filter, project permissions (bản gốc 186 unit test; hiện **660 unit test** đều qua, coverage lõi 98.3% câu lệnh / 93.2% nhánh, cả package 69.0% / 57.2%, đo tại `7474104`). Các dòng 3–10 chưa được kiểm lại sau commit `3d76c1e`.

---

## PHẦN C. THỐNG KÊ VÀ ĐÁNH GIÁ: KIỂM CHỨNG VÀ DIỄN GIẢI SÂU

### C.1 Kết quả đối chiếu số liệu báo cáo với dữ liệu gốc
Đã đối chiếu (bản 11/2026): Bảng 5.1–5.9, abstract, chương 6–7 với `eval/results/phase3_2026-11-21/*.json` và `eval/datasets/*`. **Không có số nào lệch.** Cụ thể khớp tuyệt đối: 194 = 95/21/10/31/37; 41 câu cần từ chối; dev 117/test 77; resolved 87/56; split seed 42 tái lập được từng bit; κ 0.571/0.761/−0.067; 106/110 claim; faithfulness 0.957 [0.905, 1.000]; relevancy 0.820 [0.795, 0.843] (mở rộng 43 câu: 0.781 [0.761, 0.801]; chấm lại cùng 19 câu dao động 0.767–0.820); phân bố hạng 47/28/12 (dev, hybrid); người chấm 18/19 và 4.89; khớp người–LLM 16/19.
Không tái tạo được (thiếu file): các log probe cho "66% chunk bị cắt" (`probe_*.log`), `rq2_ragas_sample20.json`, `rq2_per_sample.json`. Không lưu điểm theo **từng câu** cho Recall/MRR → Bảng 5.2–5.6 chỉ có thể sao chép từ file tổng hợp, không tính lại được.

### C.2 Vì sao +1.8 và +5.4 không có ý nghĩa: góc nhìn "đếm câu"
- +1.79 điểm = đúng **1/56**; +5.36 điểm = đúng **3/56**. Phần lớn câu có một gold chunk nên hiệu theo từng câu ∈ {−1, 0, +1}; "+1.8" nghĩa là hệ thống cuối thắng BM25 nhiều hơn thua đúng **một** câu (suy luận phù hợp với hình dạng CI). "+5.4" ≈ 3 câu thắng, 0 thua.
- **Công suất:** suy ngược độ lệch chuẩn của hiệu theo câu từ các CI đã công bố được 0.24–0.39 → mức chênh nhỏ nhất phát hiện được (80% công suất, α = 0.05, N = 56) = 2.8 × SD/√56 ≈ **9–15 điểm**. Mục tiêu +10 điểm vì thế nằm ở mép khả năng kiểm định. Muốn phát hiện 5 điểm cần ~180–480 câu; muốn phát hiện 1.8 điểm cần cỡ vài nghìn câu.
- Kết luận trung thực: nghiên cứu này mạnh ở **chẩn đoán lỗi lớn** (chênh 20–50 điểm: encoder, FTS, PDF) chứ không đủ sức xếp hạng hai cấu hình sát nhau.

### C.3 Bootstrap như đã cài và điểm yếu
- `bootstrap_ci`: 1000 mẫu, lấy phân vị chỉ số 25 và 975 của trung bình đã sắp, seed 13. `paired_bootstrap`: hiệu theo câu (hệ thống − baseline), p = `min(1, 2 × tỉ lệ mẫu có trung bình trái dấu quan sát)`, dòng số ngẫu nhiên seed+1.
- Điểm yếu cần biết gọi tên: (1) p **không tập trung về 0** (không phải bootstrap dưới H₀ chuẩn mực; phương án chuẩn: hoán vị đổi dấu); (2) với kết quả 3 thắng/0 thua, p chính xác của kiểm định dấu hai phía là **0.25**, còn bootstrap cho ≈ 0.09–0.11 (đã mô phỏng bằng chính `stats.py`: khớp hàng hybrid đã công bố, CI [0.000, ~0.125]) → bootstrap p **kém bảo thủ** hơn; (3) hiệu = 0 (hoà) được tính là "trái dấu" → p kéo về 1; (4) 1000 mẫu → nhiễu Monte Carlo ≈ ±0.014 quanh p ≈ 0.1; độ phân giải 0.002; (5) một seed duy nhất; (6) lấy mẫu theo câu bỏ qua cụm (nhiều câu chung evidence/sheet) → SE hơi nhỏ; (7) chỉ Recall@5 so BM25 được kiểm định ghép cặp; tăng MRR (+0.11 so BM25, +0.082 so hybrid) và việc re-rank hạ Recall@5 (−3.6 điểm ≈ 2 câu) **không có kiểm định**; CI MRR chồng lấn mạnh nhưng chúng không độc lập nên kiểm định ghép cặp có thể có ý nghĩa — chưa tính được vì thiếu điểm theo câu.
- Khoảng tin cậy nhị thức (Clopper–Pearson 95%) tự tính: người chấm acceptable 18/19 → **[0.74, 0.999]** (cận dưới dưới ngưỡng 85%); từ chối đúng 13/18 → [0.47, 0.90]; trả lời được vẫn trả lời 54/59 → [0.81, 0.97]; hoàn toàn trung thực 16/19 → [0.60, 0.97]. Cận dưới CI faithfulness 0.905 chỉ vừa qua 0.90 và không vững (16/19 câu đúng bằng 1.0 nên bootstrap lệch/bị chặn).

### C.4 Chọn τ: tái lập chính xác từ `tau_calibration_dev.json`
Dev: 117 câu (23 không trả lời được, 94 trả lời được). Quy tắc: tối đa F1 (từ chối là lớp dương) với ràng buộc answered recall ≥ 0.90; lưới 0.005 từ 0.500 đến 0.745.

| τ | precision | recall | answered | F1 | khả thi (≥ 0.90)? |
|---|---|---|---|---|---|
| 0.500 | 0.000 | 0.000 | 1.000 | 0.000 | có (không từ chối gì) |
| 0.505 | 0.636 | 0.609 | 0.915 | 0.622 | có |
| **0.510** | **0.640** | **0.696** | **0.904 (85/94)** | **0.667** | **có, F1 tốt nhất** |
| 0.515 | 0.600 | 0.783 | 0.872 (82/94) | 0.679 | **không** (cực đại toàn cục) |
| 0.520 | 0.581 | 0.783 | 0.862 | 0.667 | không |
| 0.580 | 0.457 | 0.913 | 0.734 | 0.609 | không |

Điểm cần nắm: tập khả thi chỉ có {0.500, 0.505, 0.510}; τ = 0.515 cho F1 cao hơn (0.679) nhưng từ chối nhầm 12 câu trả lời được nên bị loại. **Mong manh:** ràng buộc 90% chỉ được thỏa nhờ **một** câu trên dev (cần ≥ 84.6 → 85) và trên test (53/59 = 0.898 sẽ trượt; thực tế 54/59); đường F1 gần phẳng (0.62–0.68 từ 0.505 đến 0.52). Ở τ = 0.51: 16/23 từ chối đúng, 9 từ chối nhầm, 25 lần từ chối. Test (τ cố định): 13 đúng + 5 nhầm. Lưới mặc định bước 0.02 của `abstention.py` sẽ chọn τ suy biến 0.50.

### C.5 Quy trình dev/test, rò rỉ và cách nói cho đúng
- **Đúng:** mọi quyết định thiết kế (encoder, k, w, reranker, câu nào đưa cho cross-encoder, τ) dùng dev; split theo loại câu, 60/40, seed 42, nhóm theo câu hỏi chuẩn hoá giống nhau; dev và test không trùng câu.
- **Test được chấm ba lần** (cấu hình gốc, hybrid không rerank, cấu hình chọn) và dùng lại cho thí nghiệm follow-up và prompt. Báo cáo nay nói đúng như vậy; không đổi cấu hình nào sau các lần chấm đó. Chỉ các số **chốt trước** (Recall@5 0.866, MRR 0.789, context precision 0.794) là ước lượng đáng tin; **0.833 (bước follow-up) là thăm dò** vì bước đó được thiết kế sau khi thấy một kết quả test. Cách nói: "Tuning chỉ dùng dev; test dùng để báo cáo, và em ghi rõ những lần dùng lại."
- **Rò rỉ giữa dev và test (đã đo):** 16/59 câu test trả lời được có ít nhất một đoạn evidence xuất hiện cả trong câu dev; 8 câu có **đúng cùng bộ evidence**; 4 câu test gần như diễn đạt lại câu dev (độ giống 0.70–0.79). Nguyên nhân: chia theo **câu hỏi**, không theo **nguồn (sheet/đoạn)**. Hệ quả: tham số chỉnh trên dev đã "thấy" các chunk mà test nhắm tới → test là mẫu giữ lại của *câu hỏi*, không phải mẫu độc lập của *corpus*; thiên lệch lạc quan. Cách nói: "test là xác nhận giữ lại trên một corpus nhỏ, không phải ước lượng không chệch cho tổng quát".
- **Thiên lệch viết câu hỏi:** câu hỏi do LLM đọc chính corpus soạn, evidence trích nguyên văn, nhiều câu chứa mã màn hình/nhãn UI → làm BM25 mạnh (`DATASET.md` tự ghi "lexical leakage making BM25 artificially strong") → lợi thế của hybrid so BM25 có thể bị **đánh giá thấp**.
- **Trùng họ LLM:** audit nhãn và judge RQ2 đều là Claude Opus 5.5; model soạn câu hỏi không nêu tên (`author_silver.py` chỉ ghi "an LLM"). Nếu cùng họ thì có nguy cơ tự ưu ái (suy luận). Generator là Gemini — khác họ với judge.
- **Câu *date*:** loại khỏi chấm retrieval (dev 6/6, test 3/4) vì ô ngày lưu `2024-05-10 00:00:00` nhưng parser hiển thị không có phần giờ → số liệu retrieval chỉ phản ánh lookup/aggregate/multi-turn (báo cáo có nêu).
- **Mẫu RQ2 không ngẫu nhiên:** 20 hàng đầu test = 8 aggregate + 4 date + 8 lookup, không có câu không-trả-lời-được hay multi-turn.

### C.6 RQ2: bản chất của "judge" và của "người chấm"
- Faithfulness/relevancy **không** do thư viện `ragas` tạo ra. `eval/scripts/rq2_claude_judgments.py` chứa phán quyết claim và các câu hỏi sinh ngược **nhập tay** (do Claude Opus 5.5 thực hiện, có `claim_evidence.py` hỗ trợ); chỉ độ tương đồng cosine embedding được tính bằng code. Đây là LLM-as-judge thủ công theo định nghĩa RAGAS. Khi hỏi: nói thẳng như vậy, và nêu hạn chế (một judge, cùng họ với việc audit nhãn, mẫu 19 câu).
- **Người chấm 19 câu:** 19/19 đúng, 18/19 trích dẫn hỗ trợ (câu hàng 2 chỉ kèm ghi chú "ảnh không xem được"), hữu ích 4.89. κ người–LLM = 0 vì người cho 19/19 "đúng" (p_o khớp 16/19 nhưng hằng số một phía làm κ = 0).
- **Người chấm (bản báo cáo hiện hành):** một kỹ sư ở công ty chủ tài liệu, không tham gia xây hệ thống, cũng là người audit nhãn test; chấm 50 câu hai đợt (19 câu mù với judge LLM, rồi 31 câu ngày 05/12 sau các đánh giá khác): đúng 50/50, trích dẫn hỗ trợ 49/50, hữu ích 4.88, chấp nhận 49/50. Một người nên không có κ giữa người. Docstring `make_review_sheets.py` và biến `author` trong `review_agreement.py` là tên cũ: sẵn sàng nói đây chỉ là tên script, và trả lời đúng sự thật ai điền file.

---

## PHẦN D. KẾ HOẠCH (PROPOSAL) SO VỚI THỰC TẾ

Proposal được sửa sau khi có kết quả, giảng viên hướng dẫn đồng ý (báo cáo nêu ở mục 1.4 và Limitations; bảng chi tiết đã bỏ khỏi phụ lục). Theo tiêu chí bản đầu, chỉ O1 đạt trọn.

| Hạng mục | Bản đầu | Thực tế / bản sửa | Cách nói |
|---|---|---|---|
| Miền dữ liệu | Hợp đồng, bản vẽ, tiêu chuẩn, RFI | Tài liệu hệ thống đặt hàng vật liệu (5 tài liệu); thêm XLSX | Dữ liệu thật có được |
| Bộ nhãn | ≥ 100 cặp, 2 người gán + phân xử; câu hỏi người dùng thật | 194 câu silver LLM soạn, 1 người + 1 LLM audit | Hạn chế chính, đã nêu |
| Hơn BM25 | ≥ 10 điểm Recall@5 | +1.8 (p = 0.81); bản sửa chỉ yêu cầu báo cáo chênh lệch | Không đạt, nói thẳng |
| Độ trễ | P95 ≤ 6 s | 44.3 s có rerank, ~8.8 s không; tải 5–10 worker: pipeline P95 0.85–1.7 s (chưa gồm LLM) | Không đạt; cần GPU cho rerank, chưa thử trên server |
| Người chấm | ≥ 5 người, κ ≥ 0.6 | 1 người × 50 câu, 49/50, không κ | O5 đạt theo bản sửa |
| RAGAS | faithfulness, relevancy, context precision | 0.957 / 0.820 (19 câu), 0.781 (43 câu) / 0.794 | Relevancy và precision chưa đạt |
| So sánh không rerank ở mức câu trả lời | Có | Chỉ naive single-stage; các tầng so ở mức truy hồi và độ trễ | RQ3 trả lời một phần |
| Mô hình | Hosted + self-hosted | Chỉ hosted; mọi câu trả lời phụ thuộc nhà cung cấp ngoài | Hạn chế, nêu rõ |
| Chunking / mở rộng | Phân cấp, ColBERT, RAG-Fusion, HyDE, huấn luyện cross-encoder | Bỏ; dùng cross-encoder có sẵn | Future work |
| Kiểm thử | ≥ 80% coverage lõi | 98.3% / 93.2% (lõi), 69.0% / 57.2% (cả package) tại `7474104` | Đạt cho lõi |
| Quét bảo mật | Không high/critical | npm audit 0, pip-audit không lỗ hổng, Ruff-bandit 20 mục mức thấp; không pentest | Đạt, không audit độc lập |
| Phân quyền | Kiểm thử | Unit test lọc và danh tính; endpoint ngoài truy hồi vá 04/12 | Một phần |
| Prompt injection | Kiểm thử | 0/12; cận trên 95% ≈ 22% | Mẫu hẹp |
| Context precision | ≥ 0.80 | 0.794 (CI 0.71–0.87); 0.833 với bước follow-up (thăm dò) | Chưa đạt ở số chốt |
| Chỉ số khác | Uptime, tỉ lệ phân giải trích dẫn, hướng dẫn người dùng, release có tag lên staging | Bỏ; tài liệu cài đặt/kiến trúc; main triển khai lên một server | Đã bỏ |

Nguyên tắc: những chỗ đổi so với proposal là **quyết định có ghi nhận**; nói trước khi bị hỏi.

---

## PHẦN E. BỘ CÂU HỎI NÂNG CAO (ngoài 42 câu đã có) VÀ TRẢ LỜI SÂU

**E1. Chứng minh hoặc phản biện: "hybrid luôn tốt hơn từng nhánh riêng".**
Không. Trên test: hybrid (0.902) > BM25 (0.848) > dense (0.783), nhưng các hiệu không có ý nghĩa. Ở cấu hình gốc hybrid (0.582) **thua** BM25 (0.787). Hybrid chỉ tốt khi các nhánh được hiệu chỉnh: encoder phủ ngôn ngữ, BM25 thật, trọng số phù hợp. Đây là kết luận lõi của luận văn.

**E2. RRF có khuyết điểm gì? Vì sao bạn thêm trọng số?**
RRF bỏ qua độ lớn điểm (thông tin về độ chắc chắn) và đối xử mọi danh sách bình đẳng. Khi một nhánh yếu hơn rõ rệt (dense trên corpus này), trọng số bằng nhau cho nó ảnh hưởng quá mức; hạ w_dense từ 1.0 xuống 0.2 đã nâng hybrid 0.618 → 0.806 (cấu hình encoder cũ). Mở rộng có trọng số là cách đơn giản, một tham số, chọn trên dev.

**E3. Vì sao không fine-tune encoder/reranker trên corpus?**
Không có dữ liệu nhãn đủ lớn; mục tiêu là hệ thống thực tế của tổ chức nhỏ; 77+117 câu silver không đủ và sẽ làm mất tính độc lập của đánh giá. Là hướng mở rộng khi có nhãn.

**E4. "bge-m3 có chế độ sparse và multi-vector, vì sao chỉ dùng dense?"**
Muốn cô lập đóng góp của từng phương pháp (BM25 thật so dense) và giữ pipeline đơn giản/giải thích được; sparse/multi-vector của bge-m3 là hướng mở rộng (có thể thay BM25 hoặc ColBERT-style rerank).

**E5. Hiểu biết về `hnsw.iterative_scan`: nếu bộ lọc loại 99% chunk thì sao?**
Duyệt tiếp tới khi đủ top_k hoặc chạm `hnsw.max_scan_tuples` (mặc định 20 000); khi bộ lọc rất chọn lọc nên cân nhắc quét tuần tự hoặc phân vùng theo tenant (partial index/partition). Với corpus nhỏ hiện tại planner quét tuần tự nên không là vấn đề.

**E6. Cổng tin cậy chỉ nhìn đoạn hạng 1: điểm yếu?**
Câu hỏi cùng chủ đề nhưng thiếu chi tiết vẫn có đoạn rất liên quan (như câu SMTP) nên lọt qua (5/18 câu không trả lời được lọt). Hướng cải thiện: kiểm tra *độ đủ của bằng chứng* (answerability) bằng NLI/LLM, hoặc dùng nhiều đoạn đầu; đề xuất báo cáo AUROC của `s_top`.

**E7. Hai sigmoid có làm sai kết quả không?**
Không đổi thứ tự (đơn điệu) và τ đã được chọn trên chính thang này, nên kết quả vẫn đúng; chỉ khó diễn giải và khiến lưới τ phải rất mịn. Sửa: bỏ sigmoid thứ hai rồi chọn lại τ trên dev.

**E8. Nếu bị hỏi "tính năng nào bạn thật sự chứng minh là hoạt động?"**
Có số liệu: hybrid + native xlsx + bge-m3 + bge-reranker; từ chối bằng τ; faithfulness; context precision; người chấm 49/50; độ trễ và tải; coverage lõi; prompt-injection 0/12 (hẹp). Có cài đặt nhưng chưa đo: citation verifier (tắt mặc định), ablation từng tầng mức câu trả lời, LLM rewriter. Có khai báo, chưa cài: chunking phân cấp, ColBERT, Ollama.

**E9. Bảo mật: nếu tôi gửi header `x-access-tags: confidential` thì sao?** *(chuẩn bị)*
Lỗ hổng này đã được sửa: tag đến từ JWT đã ký hoặc quyền thành viên dự án; header chỉ **thu hẹp**, không thêm tag; header-only identity bị tắt ở production. Các endpoint ngoài truy hồi (tải, liệt kê, sao chép tài liệu) đã được vá và deploy ngày 04/12. Nói thẳng: đây là **lỗi triển khai**, không phải thuộc tính thiết kế; chỉ kiểm bằng unit test, chưa có audit độc lập hay pentest.

**E10. Vì sao câu trả lời Anthropic và Gemini có thể khác độ dài?**
Mặc định `max_tokens` khác (1024 và 4096) và service không truyền tham số; đây là điểm lệch cấu hình nếu so sánh hai nhà cung cấp.

**E11. Làm sao biết 34 → 0 khớp mơ hồ khi chuyển native xlsx?**
Khi map evidence sang chunk, nếu evidence khớp nhiều chunk mà không phân biệt được bằng tên sheet thì tính là mơ hồ; với index qua PDF, mất tên sheet/ranh giới hàng nên 34 evidence khớp nhiều chunk; native index mang tên sheet trong metadata và prefix nên còn 0 (`resolve_gold` đếm `ambiguous_sheet_matches`).

**E12. Vì sao độ trễ bảng 5.7 dùng N khác nhau giữa các hàng?**
Các giai đoạn đo trên 39 câu có timing; sinh chỉ lấy 19 câu trước khi hết quota (sau đó phải chờ lỗi và chuyển model dự phòng nên không đại diện); end-to-end dùng 19 câu đó. Vì thế trung vị các giai đoạn không cộng ra trung vị end-to-end.

**E13. Vì sao relevancy chưa đạt 0.85 và bạn đã thử gì?**
Câu dài thêm nội dung ngoài câu hỏi bị chấm thấp. Đã thử một khối chỉ dẫn "chỉ trả lời điều được hỏi": chênh ghép cặp +0.028 (CI 0.006–0.052), 13/19 câu cao hơn, nhưng vẫn dưới 0.85, một câu mới sai ngày (20/05 thay vì 22/05), và judge tự dao động ~0.03 giữa các lần chấm. Vì vậy **không đổi prompt**. Bản 43 câu cho 0.781; chỉ tiêu không đạt.

**E14. Câu hỏi về khái quát hoá: kết quả có áp dụng cho tài liệu xây dựng thật?**
Không khẳng định. Phát hiện định tính (encoder đa ngữ, BM25 thật, index theo cấu trúc bảng) có thể chuyển giao cho tài liệu hỗn ngữ dạng bảng; các con số và tham số tinh chỉnh thì không. Cần chạy lại trên corpus mới.

**E15. Nếu hội đồng yêu cầu chứng minh "không rò tài liệu confidential"?**
Có thể trình bày demo hai tài khoản và unit test `AccessFilter`; không có thử nghiệm đối kháng tự động. Chuẩn bị trước kịch bản demo: tài khoản không có `confidential` hỏi câu chỉ trả lời được từ tài liệu hand-over → hệ thống từ chối/không trích tài liệu đó.

---

## PHẦN F. CÁCH TRẢ LỜI NHỮNG CÂU HỎI VỀ LIÊM CHÍNH

Hội đồng đánh giá cao việc **chủ động nói giới hạn** hơn là bị phát hiện. Mẫu câu:

- Về proposal sửa: *"Proposal được sửa sau khi có kết quả, với sự đồng ý của giảng viên hướng dẫn; em nêu rõ chỉ tiêu nào bỏ và kết quả đo được."* Ví dụ cụ thể: *"Trong proposal em dự kiến hai chuyên gia gán nhãn và phân xử; thực tế không có điều kiện đó nên em dùng bộ nhãn silver có máy kiểm tra trích nguyên văn, và nhờ một người audit cùng một LLM. Em coi đây là hạn chế chính và nêu trong Threats to Validity."*
- Về kết quả không đạt: *"Mục tiêu tuyệt đối đạt ở ước lượng điểm nhưng khoảng tin cậy chưa vượt; mục tiêu +10 điểm không đạt, và với 56 câu nghiên cứu này cũng không đủ công suất để kiểm định mức +10 chắc chắn."*
- Về test: *"Tuning chỉ dùng dev. Test được chấm ba lần và dùng lại cho thí nghiệm follow-up và prompt; em chỉ coi số chốt trước là ước lượng chính, còn 0.833 là thăm dò."*
- Về người chấm: một người, ở công ty chủ tài liệu, không tham gia xây hệ thống; không có κ giữa người (xem §C.6).
- Về lỗ hổng bảo mật (§E9): đã sửa và deploy 04/12; nói đó là lỗi triển khai, chưa audit độc lập.
- Tránh: khẳng định "đã kiểm chứng trích dẫn" (verifier chưa có số liệu), "không rò quyền" (chưa có kiểm thử đối kháng), "tokenizer Việt hoá" (không tách từ), "relevancy/context precision đạt" (chưa), "RAGAS tự động" (judge nhập tay).

---

## PHẦN G. VIỆC NÊN LÀM TRƯỚC NGÀY BẢO VỆ (theo mức ưu tiên)

1. **Thuộc lòng các số chốt và các số chưa đạt:** relevancy 0.820 / 0.781, context precision 0.794, +1.8 điểm so BM25, P95 44.3 s; nói trước, đừng để bị hỏi.
2. **Chuẩn bị giải thích trình tự thực nghiệm:** test chấm 3 lần; follow-up và prompt được làm sau khi thấy kết quả test; vòng chấm thứ hai ngày 05/12 (§C.5, §E13).
3. **Người chấm:** sẵn sàng trả lời ai điền hai file Excel và vì sao script còn tên `author` (§C.6).
4. **Bảo mật:** nhớ rằng các sửa ngày 04/12 chỉ được kiểm bằng unit test, chưa audit; không nói "không rò quyền" tuyệt đối (§E9).
5. **Demo** (ba kịch bản: câu có trích dẫn tô sáng ô; câu ngoài corpus bị từ chối; hai tài khoản khác quyền).
6. **Giới hạn cần nhớ:** một corpus, 56 câu test (MDE 9–15 điểm), nhãn silver, judge LLM, độ trễ trên CPU, phụ thuộc nhà cung cấp LLM ngoài.
