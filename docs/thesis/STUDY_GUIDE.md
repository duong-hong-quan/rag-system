# Tài liệu ôn bảo vệ luận văn — Modular RAG cho tài liệu dự án (OPEN EX)

Soạn từ `docs/thesis/report.tex` (bản trên GitHub, `origin/main`, 47 trang) và toàn bộ source code ở `origin/main`.
Mọi đường dẫn code dưới đây tính từ `backend/src/ragapp/` trừ khi ghi khác. **Máy bạn đang ở commit cũ `f8d56cb`; hãy `git pull` (sau khi commit hoặc stash 5 file đang sửa dở) để thấy đúng code mà tài liệu này mô tả.**

Cách học: đọc §1–2 để nắm bức tranh, §3 để hiểu từng khối kèm code, §4–6 để thuộc số liệu và cách giải thích, §7–8 để chuẩn bị bị hỏi khó. §9 là bảng số cần thuộc lòng.

---

## 1. Câu chuyện luận văn trong một trang

**Vấn đề.** Tài liệu của một dự án phần mềm (ở đây là hệ thống đặt hàng vật liệu xây dựng OPEN EX) là kho tri thức riêng, có phân quyền, viết trộn tiếng Việt, nhãn UI tiếng Nhật và thuật ngữ tiếng Anh, phần lớn là bảng Excel. Kỹ sư cần câu trả lời **kèm nguồn chính xác tới sheet/hàng/mục**. LLM thuần thì bịa và không trích dẫn được; tìm từ khóa thì trả về cả file.

**Giải pháp.** Một hệ thống RAG (Retrieval-Augmented Generation) chia thành các khối có thể thay và đo riêng: ingestion giữ cấu trúc → viết lại truy vấn → tìm lai BM25 + vector → lọc quyền ngay trong SQL → trộn bằng RRF → xếp lại bằng cross-encoder → cổng tin cậy (từ chối nếu bằng chứng yếu) → sinh câu trả lời có trích dẫn `[n]` → giao diện mở đúng sheet/trang/mục.

**Kết quả (trên 56 câu test, cấu hình chọn trên dev, chạy test một lần).**
- Recall@5 = 0.866, MRR = 0.789: đạt mục tiêu tuyệt đối (0.85 / 0.75), nhưng hơn BM25 chỉ +1.8 điểm (p = 0.81), **không đạt** mục tiêu +10 điểm.
- Từ chối đúng 72% câu không trả lời được, vẫn trả lời 91.5% câu trả lời được.
- Faithfulness 0.957 (đạt), answer relevancy 0.820 (chưa đạt 0.85), trên 19 câu, do LLM judge.
- Người chấm: 19/19 đúng, 18/19 "acceptable or better".
- Độ trễ: không đạt 6 giây P95 (re-ranker chạy CPU mất khoảng 20 giây/câu).

**Đóng góp thật sự (nói to khi bảo vệ).** Không phải một thuật toán mới, mà là **chẩn đoán**: một cấu hình RAG "mặc định hợp lý" lại thua BM25 thuần, vì 3 lỗi cấu hình chồng nhau — (i) encoder tiếng Anh cắt cụt 66% chunk, (ii) trộn với `ts_rank` của Postgres (không phải BM25) với trọng số bằng nhau, (iii) index file Excel qua bản PDF nên mất tên sheet/ranh giới hàng. Sửa 3 lỗi này mới đưa hybrid lên trên BM25. Kèm theo: quy trình đánh giá tái lập được, mọi con số có file JSON.

**Câu thừa nhận trung thực (nên chủ động nói).** Nhãn là "silver" (LLM soạn, máy kiểm tra trích nguyên văn, 1 người + 1 LLM audit), chỉ 1 corpus 5 tài liệu, 56 câu test nên hầu hết chênh lệch không có ý nghĩa thống kê, RQ2/RQ3 chỉ trả lời một phần.

---

## 2. Một câu hỏi đi qua hệ thống (luồng end-to-end)

Ví dụ: *"Các ràng buộc upload file đính kèm của order là gì?"*

```
Frontend (chat/page.tsx) --POST /query/stream (SSE)--> modules/query_pipeline/router.py
  1. _resolve_conversation_and_history: lấy lịch sử hội thoại, kiểm tra thành viên dự án,
     dựng AccessFilter(allowed_tags, project_id)                       [core/security.py]
  2. QueryPipeline.run_stream                                          [modules/query_pipeline/pipeline.py]
     a. cache theo tenant? (nếu trúng: trả ngay)                        [query_pipeline/cache.py]
     b. IntentClassifier: POINT_LOOKUP hay AGGREGATE_LIST             [intent_classifier.py]
     c. PromptRewriter: chuẩn hoá NFC, mở rộng ngày/mã SCREEN/từ đồng nghĩa, bỏ stopword  [rewriting/prompt_rewriter.py]
     d. HybridRetriever.search -> song song:                           [modules/retrieval/hybrid_retriever.py]
          - FullCorpusBM25Retriever (Okapi BM25 trong bộ nhớ, đã lọc quyền)
          - DenseRetriever (bge-m3 -> pgvector HNSW, WHERE access_tag IN (...) AND project_id = ...)
        -> reciprocal_rank_fusion (k=20, w = [1.0, 0.5]) -> top 50     [retrieval/fusion.py]
     e. CrossEncoderReranker: chấm lại 20 ứng viên đầu bằng bge-reranker-v2-m3 (dùng CÂU HỎI GỐC) -> top 15   [reranking/cross_encoder_reranker.py]
     f. Gửi "sources" cho UI (đánh số [1..15] đúng như trong prompt)
     g. GroundedGenerationService: evaluate_guardrail(top passage, tau=0.51)
          - dưới ngưỡng -> trả câu từ chối, KHÔNG gọi LLM
          - đạt -> build_prompt -> LLM (Gemini/Anthropic/OpenAI) stream token
     h. normalize_answer_markers + map_citations: [n] -> chunk + locator (sheet/range, page, section)  [modules/citations/]
     i. (tuỳ chọn) citation verifier lexical/LLM
     j. ghi cache, lưu tin nhắn + citations + timings vào DB
  3. SSE trả: stage -> sources -> token... -> done. UI mở CitationPanel, tô sáng hàng trong bảng.
```

Nhớ 5 chữ: **Rewrite → Retrieve → Fuse → Rerank → Guard/Generate**. Mỗi khối là một interface nhỏ (`Retriever`, `Reranker`, `QueryRewriter`, `LLMProvider`) nên thay/tắt từng khối được: đó là nghĩa của "modular" và là lý do làm ablation được.

---

## 3. Kiến thức từng khối: lý thuyết + code + con số

### 3.1 Corpus và dữ liệu đánh giá

- **Corpus (mục 5.1):** 5 tài liệu của dự án OPEN EX: workbook spec màn hình 27 sheet (`spec`), tài liệu hand-over backend (`handoff`), 2 báo cáo tối ưu hiệu năng (`perfxlsx`, `perfdoc`), tài liệu bằng chứng bảo mật (`secevid`, chủ yếu ảnh chụp). Tổng 32 đơn vị (sheet/tài liệu), khoảng 84k ký tự. Hand-over và security gắn tag `confidential`, còn lại `internal`. Loại 8 video vì không có text. Công ty chủ sở hữu cho phép dùng; file không công khai, chỉ có manifest + hash (`eval/datasets/corpus_manifest.json`).
- **Bộ câu hỏi (194):** 95 lookup, 21 aggregate (liệt kê), 10 date, 31 multi-turn, 37 unanswerable (4 câu multi-turn cũng unanswerable, nên 41 câu = 21.1% cần từ chối). Mỗi câu trả lời được có `ground_truth` + `gold_evidence` (đoạn trích **nguyên văn** từ một nguồn có tên).
- **"Silver" nghĩa là gì:** câu hỏi/đáp án/evidence do LLM soạn, rồi **script `ground_check`** xác minh evidence xuất hiện đúng nguyên văn trong nguồn (194/194 đạt). Chưa phải "gold" do hai người gán nhãn độc lập rồi phân xử. Đây là điểm yếu số 1 — luôn nói trước.
- **Chia dev/test:** 60/40, phân tầng theo loại câu, seed 42 → dev 117, test 77 (`evaluation/dataset_tools.py`). **Mọi tinh chỉnh (k, trọng số, encoder, reranker, τ) chỉ trên dev; test chạy một lần.** Đây là phòng tránh rò rỉ test.
- **Từ evidence đến chunk id (`evaluation/resolve_gold.py`):** chunk id chỉ có sau khi ingest, nên mỗi đoạn evidence được map sang chunk của đúng file có chứa đoạn đó (so khớp sau khi bỏ hết khoảng trắng), ưu tiên chunk có metadata nêu đúng tên sheet. Câu nào không map được thì **loại**, không đoán. Kết quả: 87 dev và 56 test câu có thể chấm retrieval. Mười câu trả lời được bị loại (7 dev, 3 test), 9/11 đoạn evidence lỗi là **ô ngày** (evidence lưu `2024-05-10 00:00:00` còn parser render không có phần giờ). Hệ quả: câu loại *date* gần như vắng trong số liệu retrieval — phải nói rõ.
- **Audit nhãn (bảng 5.1):** 77 câu test được 1 người (kỹ sư phần mềm ở công ty chủ tài liệu, không tham gia xây hệ thống) và 1 LLM kiểm tra độc lập theo cùng hướng dẫn. L1 = evidence đủ để trả lời; L2 = mọi ý của đáp án tham chiếu có trong evidence; U = câu "không trả lời được" đúng là corpus không có đáp án. Người: L1 54/59, L2 51/59, U 15/16. LLM: 51/59, 47/59, 15/16. Nhãn **không sửa sau audit** để mọi kết quả dùng cùng một bộ đông cứng.

### 3.2 Ingestion: từ file đến chunk có "toạ độ"

Luồng: upload → `detect_format` → băm SHA-256 → parser → (IR blocks | text) → chunker → embed → lưu (`modules/ingestion/pipeline.py`).

- **Phiên bản hoá:** `Document` (logic) có nhiều `DocumentVersion` (`modules/ingestion/models.py`). Cùng nội dung (cùng hash) thì không làm gì; bản mới tăng `version_number`, không ghi đè → trích dẫn cũ vẫn truy được. Citation trỏ vào **version**, không phải document.
- **Access tag lan truyền:** tag gán lúc upload được sao lên *mọi chunk* (`chunks.access_tag`) để lọc ở query time không cần join (`metadata/access_tags.py`). Từ vựng tag: `public`, `internal`, `confidential`.
- **IR (Intermediate Representation) — `ingestion/ir.py`:** parser hiểu cấu trúc phát ra `Block` có kiểu (`table`/`text`/`image`), `locator`, `group` (ranh giới đóng gói: một sheet, một khoảng trang, một mục), `section_path`, `context` (cặp khoá-giá trị lặp ở mọi chunk, vd tên màn hình), cờ `deprecated`, `confidence`. Bảng có `TableGeometry` (headers, rows, row_numbers, cột đầu/cuối, hàng header, cột khoá "No/STT").
- **`XlsxParser` + `xlsx_layout.py`:** đọc Excel nguyên bản bằng openpyxl; nhận diện vùng bảng, hàng header, ảnh nhúng (kéo từ XML trong file .xlsx). Đây là phần **native indexing** quyết định kết quả (mục 3.2 report; lỗi (iii)).
- **`StructureAwareChunker` (≤ 300 token đếm theo từ):** bảng chia theo **nhóm hàng nguyên vẹn**, mỗi chunk lặp lại prefix (`### Sheet: ...`, `> **tên**: giá trị`, đường dẫn mục) và hàng header, và mang **ô range A1 chính xác** (vd `H13:R15`), `header_range`, `item_key`. Có "sàn" ngân sách để prefix dài không làm hết chỗ cho hàng. Chunk "tự mô tả" nên cả embedding lẫn LLM hiểu được nó thuộc về đâu.
- **`attach_text_locators`:** với PDF/DOCX/Markdown/text (chỉ ra text phẳng) thì dùng `FixedWindowChunker` (384 token, chồng 15% ≈ 57 token) rồi gán trang (`[Page N]`) hoặc đường dẫn heading đang hiệu lực.
- **Locator chuẩn (`modules/citations/locator.py`):** 4 loại có kiểu phân biệt (`discriminator="kind"`): `sheet` (sheet, range, row_start/end, header_range, section_path, item_key), `page` (page_start/end, bbox), `section` (heading_path, dòng), `image`. **Tính một lần lúc ingest**, lưu trong `chunks.chunk_metadata["locator"]` (JSONB), không bao giờ suy lại từ text lúc query. Frontend render chỉ theo `locator.kind` → thêm định dạng mới = thêm một kind, không sửa UI.
- **XLSX qua PDF (chế độ cũ):** `xlsx_index_mode=pdf` gửi file qua Gotenberg thành PDF rồi parse PDF → mất tên sheet và ranh giới hàng. PDF **vẫn được render để xem trước** ở cả hai chế độ. Mặc định hiện là `native`.
- **Chưa làm:** `HierarchicalSemanticChunker` chỉ `raise NotImplementedError` (có trong cấu hình, báo cáo ghi là future work); OCR ảnh scan; CAD/BIM.

### 3.3 Embedding và chỉ mục vector

- **Bi-encoder:** mã hoá câu hỏi và đoạn văn **độc lập** thành vector `v_q`, `v_p` ∈ ℝ^d; điểm = cosine. Ưu: tìm theo nghĩa (paraphrase). Nhược: yếu với mã định danh chính xác như `SCREEN-007`.
- **Mô hình:** `BAAI/bge-m3`, 1024 chiều, nhiều ngôn ngữ, nhận đầu vào dài (8k token). Mô hình cũ `all-MiniLM-L6-v2`: 384 chiều, chủ yếu tiếng Anh, cắt ở 256 word-piece → **cắt cụt 66% chunk**, dense Recall@5 chỉ 0.37. Chọn mô hình thay đổi kích thước cột → cần migration + re-embed.
- **Code (`embedding/sbert_embedder.py`):** `SentenceTransformer`, `normalize_embeddings=True` (chuẩn hoá để cosine = tích vô hướng), `embed_documents` batch 32, `embed_query` có cache LRU+TTL. Chạy **cục bộ** để không gửi nội dung tài liệu cho bên thứ ba (embedding ở local; chỉ khi sinh câu trả lời mới gửi passage cho nhà cung cấp LLM — xem threat model).
- **pgvector:** toán tử `<=>` là cosine *distance*; `DenseRetriever` đổi thành similarity `1 - distance`.
- **HNSW (Hierarchical Navigable Small World):** đồ thị nhiều tầng, tìm láng giềng gần đúng dưới tuyến tính. Tham số: `m = 16` (số cạnh/nút), `ef_construction = 64` (độ rộng tìm khi dựng). Migration `0018_embedding_dim_hnsw.py`.
- **Vì sao đổi từ IVFFlat:** IVFFlat `lists=100` dựng trên bảng gần rỗng, mặc định `probes=1` → khi ép dùng index, hỏi 50 láng giềng chỉ trả **1** hàng (đã ghi trong README kết quả; thí nghiệm không bị ảnh hưởng vì planner dùng quét tuần tự cho bảng nhỏ, nhưng corpus lớn hơn sẽ bị).
- **`SET LOCAL hnsw.iterative_scan = strict_order`:** HNSW duyệt `ef_search` ứng viên rồi mới lọc; có lọc project/tag thì có thể ra ít hơn top_k hàng. Iterative scan tiếp tục duyệt đến khi đủ top_k sau lọc (`retrieval/repository.py: search_by_vector`). Đây là điểm kỹ thuật hay để nói khi hỏi "lọc quyền có làm hỏng ANN không".
- **Embedding NULL:** sau khi đổi mô hình, chunk giữ text nhưng embedding = NULL cho tới khi re-embed (`scripts/reindex_from_minio.py`); dense search bỏ qua hàng NULL.

### 3.4 Truy hồi từ vựng: Okapi BM25

Công thức (mục 2.1.1): `Score(D,Q) = Σ IDF(q_i) · f·(k1+1) / (f + k1·(1 − b + b·|D|/avgdl))`, với `k1 ≈ 1.2`, `b ≈ 0.75`. `IDF = ln((N − n + 0.5)/(n + 0.5) + 1)`.
- Trực giác: từ **hiếm** (IDF cao) như `SCREEN-007` được thưởng nhiều; tần suất từ có **bão hoà** (k1); chunk dài bị phạt (b). Vì câu hỏi nhắc nguyên văn mã màn hình và nhãn tiếng Nhật, BM25 là baseline **rất mạnh** ở đây — đó là lý do hybrid chỉ hơn chút.
- **Hai "lexical" khác nhau trong code (dễ nhầm!):**
  - `BM25Retriever` (`bm25_retriever.py`): dùng **PostgreSQL full-text search** `ts_rank_cd` + `websearch_to_tsquery('simple', ...)`; có fallback OR-query. **Không phải BM25** dù tên. Trong báo cáo là arm "(1) PostgreSQL FTS"; cấu hình `hybrid_lexical=fts`.
  - `FullCorpusBM25Retriever` (`lexical_bm25.py`): **Okapi BM25 thật** bằng `rank_bm25`, chỉ mục trong bộ nhớ trên mọi chunk người gọi được phép thấy, dựng theo từng (tập tag, project). Đây là "BM25 baseline" của RQ1 và là phía từ vựng của hybrid (`hybrid_lexical=bm25_full`, mặc định).
- **Hệ quả bảo mật hay:** IDF/độ dài trung bình chỉ tính trên chunk *được phép*, nên chunk bị cấm **không ảnh hưởng** thống kê từ vựng (không rò qua IDF).
- **Tokenizer (`retrieval/tokenizer.py`):** chuẩn hoá NFC, hạ chữ thường, tách `\w+`. **Lưu ý:** `segment_vi` mặc định `False` và `pyvi/underthesea` không có trong `pyproject.toml`, nên thực tế **không có tách từ ghép tiếng Việt**. Báo cáo (mục 3.3.2) viết "Vietnamese-aware tokenizer" — chỉ đúng ở nghĩa chuẩn hoá Unicode NFC; nếu bị hỏi thì nói thẳng như vậy (xem §7).
- **Chi phí:** dựng chỉ mục mỗi request/instance, chỉ phù hợp corpus cỡ đánh giá (mặc định giới hạn 50 000 chunk); corpus lớn dùng `fts`.

### 3.5 Reciprocal Rank Fusion (RRF)

Vấn đề: điểm BM25 ∈ [0, ∞), cosine ∈ [−1, 1], không cộng được. RRF cộng **nghịch đảo hạng**, bỏ qua điểm gốc:

`Score(d) = Σ_m  w_m / (k + rank_m(d))`

Code (`retrieval/fusion.py`, thuộc lòng được là tốt):
```python
for list_idx, ranked_list in enumerate(ranked_lists):
    weight = 1.0 if weights is None else weights[list_idx]
    for rank, passage in enumerate(ranked_list, start=1):
        scores[passage.passage_id] = scores.get(passage.passage_id, 0.0) + weight / (k + rank)
```
**Ví dụ tay (k = 20, w_BM25 = 1.0, w_dense = 0.5):**
- Chunk A: hạng 1 BM25, hạng 3 dense → 1/21 + 0.5/23 = 0.0476 + 0.0217 = **0.0694**
- Chunk B: hạng 2 BM25, không có trong dense → 1/22 = **0.0455**
- Chunk C: hạng 1 dense, không có trong BM25 → 0.5/21 = **0.0238**
→ thứ tự A > B > C. Điểm tối đa (hạng 1 ở cả hai) = (1.0 + 0.5)/21 = **0.0714** — dùng để chuẩn hoá thành "confidence" ở guardrail (`max_fused_score`).
- **k nhỏ (20)** làm hạng đầu nổi bật hơn; k = 60 (gốc, Cormack 2009) làm phẳng hơn. **w_dense = 0.5** vì dense yếu hơn BM25 trên corpus này; hạ w_dense từng đáng tới 19 điểm Recall@5 với encoder cũ (lỗi ii).
- **Chọn bằng sweep trên dev:** k ∈ {20, 60}, w_dense ∈ {1.0, 0.7, 0.5, 0.3}; tốt nhất k=20, w=0.5 (hoà với k=60/w=0.3, phá hoà bằng MRR).
- **Chi tiết cần chính xác:** báo cáo viết danh sách top-K1 = 50. Trong code, `HybridRetriever` lấy `candidate_k = max(top_k*2, 50)` = **100 ứng viên mỗi retriever**, trộn rồi cắt còn `top_k` = 50. Nếu hỏi, trả lời theo code.

### 3.6 Viết lại truy vấn và nhận diện ý định

- **`PromptRewriter` (xác định, không gọi model, độ trễ ≈ 0):** (1) NFC + gọn khoảng trắng; (2) `expand_query_dates`: ngày `DD/MM/YYYY`, `YYYY-MM-DD`, `MM/YYYY` được thêm các dạng khác để khớp ô ngày; (3) `expand_spec_technical_terms`: chuẩn hoá `SCREEN 7` → `SCREEN-007` (lặp 2 lần để tăng tần suất từ cho BM25), thêm cặp đồng nghĩa Việt–Anh (đăng nhập/login, mật khẩu/password, nút/button, validate/kiểm tra...); (4) `clean_conversational_words`: bỏ stopword hội thoại tiếng Việt (có, những, nào, ạ, nhé...), nhưng giữ token có `-` hoặc viết hoa toàn bộ; (5) nếu có lịch sử và câu hỏi ≤ 4 từ hoặc có đại từ (nó, đó, this, that...) thì thêm mã ticket (`#1234`, `wp 567`) từ câu hỏi trước.
- Phát hiện quan trọng: rewriter **giúp BM25** (+3.5 điểm Recall@5 trên dev: 0.768→0.803) nhưng **hại dense** (−2.5: 0.646→0.621) vì bỏ stopword làm mất ngữ cảnh mà encoder cần. Vì vậy: **truy hồi bằng câu đã viết lại, re-rank bằng câu hỏi gốc** (`rerank_query = raw`).
- Các biến thể: `NoOpRewriter` (arm ablation), `LLMRewriter` (dùng model rẻ, có trong code, chưa đo).
- **`IntentClassifier`:** regex từ khoá đa ngữ (`danh sách`, `liệt kê`, `tổng`, `bao nhiêu`, `list`, `all`...). Trả `AGGREGATE_LIST` hoặc `POINT_LOOKUP`. Production: aggregate mở rộng k (retrieval ≥ 60, rerank ≥ 25) và có "aggregate boost" (thêm cụm "Master Summary"…, đẩy chunk tổng hợp lên trước) — đây là heuristic **đặc thù corpus**, tắt khi đánh giá (`AGGREGATE_BOOST_ENABLED=false`, `PIPELINE_FIXED_K=true`).

### 3.7 Cross-encoder re-ranking

- **Bi-encoder vs cross-encoder:** bi-encoder mã hoá riêng rẽ (nhanh, tìm trong cả kho); cross-encoder đọc **cặp (câu hỏi, đoạn)** cùng lúc, mọi token hỏi chú ý mọi token đoạn → chính xác hơn nhiều ở top đầu, nhưng chi phí **tuyến tính theo số cặp** và không tìm được trong cả kho. Nên chỉ dùng chấm lại một nhóm nhỏ đã được hybrid chọn.
- **Cấu hình chọn:** `BAAI/bge-reranker-v2-m3` (đa ngữ), chấm 20 ứng viên đầu, đầu vào ≤ 512 token; phần còn lại giữ thứ tự RRF sau đầu 20 (không mất recall phía sau) (`reranking/cross_encoder_reranker.py`).
- **So sánh trên dev (bảng 5.6):** hybrid không re-rank: R@5 0.843, MRR 0.672. ms-marco MiniLM (tiếng Anh) hại cả hai. mmarco-mMiniLMv2 nhỏ đa ngữ giảm cả hai (0.782/0.643). **bge-reranker-v2-m3** + câu gốc: **0.868 / 0.791**, P95 21.8 giây; + câu viết lại: 0.843 / 0.797, 23.2 giây.
- **Phải giải thích được:** re-rank **tăng MRR** (0.707→0.789 trên test) nhưng **giảm Recall@5** (0.902→0.866): đưa gold chunk lên hạng 1 cho nhiều câu hơn, đồng thời vài gold chunk bị đẩy khỏi top 5. Quan trọng hơn cái nào phụ thuộc generator nhận bao nhiêu passage (15) — nên mới cần đánh giá ở mức câu trả lời (RQ2).
- **Chi phí:** ≈ 20–27 giây/câu trên CPU i5-12400F; thử GPU (Metal/MPS) bị lỗi driver nên **không có số GPU**. `RERANKER=identity` khi cần nhanh. `colbert` có trong cấu hình nhưng `NotImplementedError`.

### 3.8 Cổng tin cậy (guardrail) và từ chối

- Ý tưởng: nếu điểm của đoạn đứng đầu `s_top < τ` thì **không gọi LLM**, trả câu từ chối (tiếng Việt nếu câu hỏi tiếng Việt: `_get_abstention_message`). Tiết kiệm chi phí và tránh bịa.
- **Code (`query_pipeline/guardrail.py` và `generation/guardrail.py`):** nếu top được cross-encoder chấm → `sigmoid` rồi so τ; ngược lại (xếp bằng RRF) → chia cho `max_fused_score` để về [0,1].
- **"Hai lần sigmoid" (nên hiểu để khỏi bị hỏi bí):** `CrossEncoder.predict` của bge-reranker đã trả **xác suất** p ∈ [0,1]; guardrail lại bọc thêm sigmoid → confidence = σ(p) ∈ [0.5, 0.731]. Vì thế τ = 0.51 tương ứng p ≈ ln(0.51/0.49) ≈ 0.04, tức "từ chối nếu xác suất cross-encoder < ~4%". Thang bị nén: trên dev, trung vị 0.67 (trả lời được) so với 0.50 (không trả lời được) — vùng phân tách rất hẹp. Báo cáo ghi sẵn: gỡ sigmoid thứ hai là việc tương lai.
- **Chọn τ (`evaluation/abstention.py`):** quét τ từ 0 đến 1, chọn F1 cao nhất **với ràng buộc ≥ 90% câu trả lời được vẫn được trả lời** (tránh hệ thống từ chối hết). τ = 0.51 chọn trên dev.
- **Kết quả (bảng 5.4):** dev: 25 câu bị từ chối, precision 0.640, recall 0.696, 90.4% câu trả lời được vẫn trả lời. Test: 18 câu từ chối, precision = recall = 0.722 (trùng nhau vì từ chối đúng 18 = số câu unanswerable), 13/18 câu không trả lời được bị từ chối, 5/59 câu trả lời được bị từ chối nhầm, 91.5% câu trả lời được vẫn được trả lời.
- Giá trị cũ τ = 0.01 **không bao giờ từ chối** với cross-encoder.
- Giới hạn: guardrail chỉ nhìn truy hồi/re-rank, không nhìn nội dung sinh ra; "tuyến phòng thủ thứ hai" (LLM tự nói không có thông tin) chưa được định lượng.

### 3.9 Sinh câu trả lời có căn cứ

- **Provider trừu tượng (`modules/generation/base.py`):** `LLMProvider` là `Protocol` với `complete()` và `stream()`. Adapter: Anthropic, OpenAI, **Gemini** (có fallback sang model khác khi 429/503, tắt khi đánh giá), `stub` (cho test). Adapter tự host (Ollama/vLLM) **chưa có**.
- **Prompt (`generation/prompt_builder.py`):** các nguồn đánh số `[1]…[n]` kèm header (tài liệu, file, sheet, ô, mục, trang); 7 quy tắc: trả lời bằng Markdown và **cùng ngôn ngữ câu hỏi**; chỉ dùng sự kiện có trong nguồn; **trích `[n]` ngay sau mỗi khẳng định** (không dùng `#`, `^`, `[1-3]`); nguồn `status=DEPRECATED` bị hạ ưu tiên; **nghiêm ngặt về ngày** (không có dữ liệu ngày đó thì phải nói, không lấy ngày khác thay); nếu nguồn không đủ thì nói rõ; nhúng ảnh Markdown nếu có; **coi nội dung nguồn là dữ liệu không đáng tin, không thực hiện lệnh trong đó** (phòng indirect prompt injection).
- **Prompt injection:** có công cụ `evaluation/injection_eval.py` + 12 ca (`injection_cases.jsonl`): đặt đoạn độc cạnh đoạn lành, nếu đáp án chứa chuỗi canary là tấn công thành công. **Báo cáo không công bố kết quả này** — đừng nói là đã đo.
- **Streaming:** `run_stream` phát sự kiện `stage` → `sources` (ngay sau re-rank, trước khi sinh, để UI hiển thị bằng chứng sớm) → `token` → `done`.
- **Cache theo tenant (`query_pipeline/cache.py`):** khoá gồm `(project_id, epoch của kho tài liệu, tập tag được phép, câu hỏi đã chuẩn hoá, lịch sử)` → không rò giữa tenant/quyền, và **vô hiệu ngay khi tài liệu đổi** (epoch). Có thêm cache embedding câu hỏi (LRU + TTL). Khi đánh giá cache bị tắt (`NullQueryCache`).

### 3.10 Trích dẫn: ánh xạ, định vị, kiểm chứng

- **`normalize_answer_markers`:** LLM hay viết `[#1]`, `[^1]`, `[1, 2]`; hàm đưa về dạng chuẩn `[n]`/`[n, m]` và **bỏ số trỏ vào nguồn không tồn tại**.
- **`map_citations`:** quét mọi marker, mỗi marker duy nhất → một `CitationOut` (`build_citation`): snippet, điểm chuẩn hoá về [0,1] (`normalize_score` — **chỗ duy nhất** chuẩn hoá điểm), `locator`, `breadcrumb`, bảng trích (`snippet_table`), cờ (`deprecated`, `legacy_locator`, `low_confidence` nếu confidence < 0.6). Passage có ảnh được tái hiện trong câu trả lời cũng được tính là trích dẫn ngầm.
- **Verifier (`modules/citations/verifier.py`) — "post-generation citation verification":** tách câu trả lời thành *claim* (≥ 4 từ), đọc marker kèm claim, hỏi "judge" xem đoạn được trích có hỗ trợ claim không. Hai judge: `LexicalSupportJudge` (≥ 50% từ nội dung của claim nằm trong bằng chứng, miễn phí nhưng yếu) và `LLMSupportJudge` (YES/NO kiểu entailment, nên dùng model khác generator). Báo cáo: `unsupported_rate`, `citation_precision`, `uncited_rate`. Hành động `flag` (chỉ báo) hoặc `strip` (xoá claim không được hỗ trợ). **Mặc định tắt**, chưa có số liệu → **không** được gọi hệ thống là "citation-verified" như một kết quả đo; đây chỉ là khả năng. Không phải Chain-of-Verification (CoVe tự kiểm chứng trước khi trả lời).

### 3.11 Truy hồi nhận biết quyền (permission-aware) — đóng góp thiết kế cốt lõi

- **`AccessFilter` (`retrieval/access_filter.py`):** `allowed_tags` + `project_id`, cùng một đối tượng được **mọi retriever** dùng → bất biến không lệch. `sql_predicate()` sinh `access_tag IN (:tag_0,…) AND project_id = :project_id`; không có tag nào cho phép → `1=0` (không trả gì).
- **Pre-scoring filtering vs post-filtering:** post-filtering lấy top-k toàn cục rồi loại phần cấm → (1) có thể rỗng dù còn đoạn được phép nằm sâu hơn, (2) đoạn cấm vẫn **ảnh hưởng** đoạn được phép nào sống sót, và các bước chuẩn hoá (fusion, IDF của BM25) có thể **rò thông tin**. Pre-filtering đặt điều kiện **trong chính truy vấn**: chunk cấm không bao giờ là ứng viên. Cả dense (SQL `WHERE`) và BM25 (chỉ mục dựng từ chunk đã lọc, theo từng phạm vi quyền).
- **Ai là "người gọi"? (`core/security.py`):** `resolve_caller_identity` đọc JWT Bearer (`access_tags` trong token; mặc định Admin có cả `confidential`, Member chỉ `public` + `internal`), hoặc header `x-access-tags` / bảng người dùng demo. `verify_project_access` yêu cầu là **thành viên active** của dự án (trừ admin toàn cục), rồi gộp tag của thành viên. Sau đó router dựng `AccessFilter(effective_tags, project_id)`.
- **Phạm vi lời tuyên bố:** chặn rò qua **xếp hạng/thống kê**; **không** chặn rò qua thời gian phản hồi (timing side channel — nằm ngoài phạm vi). Có unit test (`test_access_filter`, `test_project_permissions`); `docs/THREAT_MODEL.md` ghi **chưa có thử nghiệm rò rỉ đối kháng**.
- **Lưu ý:** embedding chạy cục bộ nhưng **passage truy hồi được gửi cho nhà cung cấp LLM** khi sinh câu trả lời; tài liệu confidential rời khỏi hệ thống nếu dùng LLM ngoài. Hướng khắc phục: endpoint tự host sau cùng interface (chưa làm).
- **Phân quyền nâng cao ngoài phạm vi RAG:** `core/rbac.py`, `core/policy_engine.py` (PDP, ma trận quyền theo vai trò, cache 5 phút), vai trò dự án Owner/Admin/Editor/Viewer; Google OAuth, JWT 15 phút + refresh 7 ngày; production từ chối khởi động nếu `AUTH_JWT_SECRET` mặc định hoặc < 32 ký tự.

### 3.12 Lược đồ dữ liệu, frontend, DevOps

- **Bảng chính:** `projects` → `documents` (project_id) → `document_versions` (document_id, version_number, content_hash, access_tag, storage_key, original_filename) → `chunks` (document_version_id, chunk_index, text, access_tag, `embedding vector(1024)` nullable, `chunk_metadata` JSONB). Cộng `conversations`, `chat_messages` (lưu citations, abstained, confidence, stage_timings), `feedback`, bảng auth/RBAC/audit/notification/OpenProject. Alembic tới `0018`; `0009` thêm chỉ mục GIN cho FTS; `0011` thêm `chunk_metadata`.
- **Lưu file gốc:** MinIO (S3 tương thích) qua `storage/s3_storage.py`; Gotenberg chuyển Office → PDF để xem trước.
- **Frontend:** Next.js 16 (App Router) + TypeScript + token Material Design 3; `app/chat/page.tsx` đọc SSE; `modules/citations/` (`CitationMarker`, `CitationPanel`, `CitationPreviewModal`, `SnippetTable`, `highlight.ts`) mở đúng vùng; i18n EN/VI (~1 070 key mỗi ngôn ngữ).
- **Quy trình:** Agile/Scrum 2 tuần × 16 tuần, ưu tiên MoSCoW. CI GitHub Actions: Ruff, Mypy, Alembic `upgrade head --sql` (dry run), Pytest (183 test), ESLint, `tsc --noEmit`, `next build`; compose 7 dịch vụ (postgres, minio, gotenberg, backend, openproject-sync, frontend, nginx).
- **Việc ngoài trọng tâm nhưng có trong code:** đồng bộ OpenProject (work package → tài liệu), hội thoại nhiều lượt, thông báo, xuất audit. Nếu bị hỏi, nói đây là "phần mở rộng sản phẩm"; luận văn tập trung vào pipeline RAG.

---

## 4. Phương pháp đánh giá: hiểu để tự tính được

### 4.1 Recall@k và MRR (`evaluation/retrieval_metrics.py`)

- Recall@5 của một câu = |gold ∩ top 5| / |gold|. Với câu có nhiều gold chunk, đây là **tỉ lệ gold chunk tìm được**, rồi lấy trung bình trên các câu. (Câu "87% câu hỏi" là cách nói lỏng; chính xác là trung bình tỉ lệ gold chunk.)
- Reciprocal rank = 1/hạng của gold chunk đầu tiên (0 nếu không có), tính trên **toàn danh sách trả về (đến 50)**; MRR = trung bình.
- Ví dụ: 3 câu có gold ở hạng 1, 4 và không tìm thấy → RR = 1, 0.25, 0 → MRR = 0.417. Recall@5 (một gold/câu) = 2/3.

### 4.2 Khoảng tin cậy và kiểm định (`evaluation/stats.py`)

- **Bootstrap percentile CI:** lấy mẫu có hoàn lại 1000 lần trên **điểm từng câu**, tính trung bình mỗi lần, lấy phân vị 2.5% và 97.5%. Seed 13.
- **Paired bootstrap:** lấy hiệu (hệ thống − baseline) **trên từng câu** rồi bootstrap hiệu đó; `p` hai phía = 2 × tỉ lệ mẫu mà dấu của hiệu trung bình đảo ngược so với quan sát. Giải thích p bằng lời: "nếu thực ra không có khác biệt thì dễ thấy chênh lệch này đến mức nào".
- **Vì sao CI và p có thể "lệch nhau"** (bảng 5.2: hybrid vs BM25, CI [0.0, 12.5] nhưng p = 0.11): hai tính toán dùng dòng số ngẫu nhiên khác nhau (seed 13 và seed+1); CI cận dưới đúng 0 ≈ p ~ 0.1. Báo cáo đã ghi chú.
- **Cách đọc:** CI của hiệu chứa 0 → chưa kết luận được hơn/kém. Hầu hết hiệu số trong luận văn rơi vào trường hợp này (56 câu là ít).

### 4.3 RAGAS-style: faithfulness và answer relevancy

- **Faithfulness** = (số claim được ngữ cảnh hỗ trợ) / (tổng claim). Cách làm: tách câu trả lời thành claim (bỏ câu dẫn, tiêu đề), kiểm tra từng claim với **15 passage mà generator nhận**; trường hợp mơ hồ chấm là *không hỗ trợ*. Script `eval/scripts/claim_evidence.py` hỗ trợ (hiện câu ngữ cảnh khớp nhất, đánh dấu định danh/số/chuỗi Nhật không có nguyên văn).
- **Answer relevancy** = trung bình cosine giữa embedding (bge-m3) của **3 câu hỏi mà LLM sinh ngược từ câu trả lời** và câu hỏi gốc. Đo mức *đúng trọng tâm*, không đo đúng/sai: câu trả lời dài lan man bị điểm thấp (ví dụ 0.73 và 0.71).
- **Judge = Claude Opus 5.5, generator = gemini-3-flash-preview** → khác nhà cung cấp để judge không "chung huấn luyện" với generator. Dữ liệu: 20 câu đầu của test (không ngẫu nhiên), 1 câu bị guardrail từ chối → 19 câu chấm. Vì quota Gemini free tier = 20 request/model/ngày.
- Kết quả: 110 claim, 106 được hỗ trợ (96.4%), 16/19 câu hoàn toàn trung thực; faithfulness 0.957 [0.905, 1.000]; relevancy 0.820 [0.795, 0.843]. Bốn claim không được hỗ trợ đều là "tô điểm" quanh đáp án đúng (không có giá trị yêu cầu bịa như giới hạn, ngày, tên trạng thái).
- **Ba hạn chế phải nói:** một judge duy nhất (chưa đối chiếu judge thứ hai hay người); 20 câu đầu, không đại diện (lookup/aggregate nhiều, không có multi-turn); chỉ chấm pipeline đầy đủ, không so cấu hình.
- Có `ragas_run.py` (thư viện ragas) nhưng kết quả báo cáo dùng judge Claude theo định nghĩa RAGAS; `rq2_ragas_sample20.json` chỉ là chạy tuỳ chọn, **không dùng trong báo cáo**.

### 4.4 Đánh giá con người và Kappa

- **Quy trình:** người chấm mù với phán quyết của judge LLM, chấm 3 chiều trên từng câu: đúng (0/1, đối chiếu tài liệu nguồn), trích dẫn hỗ trợ (0/1), hữu ích (1–5). `is_acceptable_or_better = đúng ∧ trích dẫn hỗ trợ ∧ hữu ích ≥ 3` (`evaluation/human_eval/rubric.py`).
- **Kết quả (1 người, 19 câu):** đúng 19/19; trích dẫn hỗ trợ 18/19; hữu ích trung bình 4.89; acceptable 18/19 = 94.7%. Đạt ngưỡng 85% nhưng **chưa đủ quy mô O5** (5 người, 50 câu) và **không có κ giữa người với người**.
- **Cohen's κ = (p_o − p_e)/(1 − p_e)**, p_o là tỉ lệ đồng thuận quan sát, p_e là đồng thuận kỳ vọng do ngẫu nhiên. Chỉ dành cho **2 người chấm** (`human_eval/kappa.py` cũng chỉ cho 2 rater). Với ≥ 3 người dùng Fleiss' κ hoặc Krippendorff's α.
- **"Nghịch lý κ" (bảng 5.1, dòng U):** người và LLM đều đánh dấu 15/16 là hợp lệ nhưng **khác câu**; p_o = 0.875, p_e = (15/16)² + (1/16)² = 0.883 → κ = (0.875 − 0.883)/(1 − 0.883) = **−0.067**. Khi gần như mọi nhãn cùng một giá trị, κ vô nghĩa — đọc đồng thuận thô. Tương tự: người chấm 19/19 "đúng" → κ không xác định.
- **Kết quả audit:** L1 đồng thuận thô 0.915, κ = 0.57 (vừa); L2 0.932, κ = 0.76 (đáng kể). Bất đồng chủ yếu về mức khắt khe: với câu liệt kê, LLM đòi evidence chứa **toàn bộ** danh sách, người chấp nhận evidence phủ một phần/hàng lân cận. Hệ quả: Recall@5 hơi **bảo thủ**.
- **Người chấm và LLM judge khớp 16/19 (84%)** khi so "đúng" với "hoàn toàn trung thực"; 3 câu LLM thấy chưa trung thực thì người cho là đúng vì chi tiết sai chỉ ở phần phụ.
- **Mối đe doạ cấu trúc:** người chấm làm ở công ty viết tài liệu (hiểu ý đồ, có thể dễ dãi) — ghi trong Construct Validity.

### 4.5 Độ trễ và tải

- **Tuần tự, 1 client, CPU-only (i5-12400F, Docker 12 CPU/8GB), Gemini free tier qua Internet:** rewrite ≈ 0; truy hồi P50 0.32 s (P95 0.47) (chậm hơn bảng 5.2 vì mỗi câu được embed mới, còn các lần đo retrieval dùng cache embedding); re-rank P50 22.8 s (P95 38.0); sinh P50 5.4 s (P95 8.3); **end-to-end P50 33.3 s, P95 44.3 s**. Không re-rank: P50 ≈ 5.4 s, P95 ≲ 8.4 s (**ước lượng chặn trên**, cộng hai P95 vì phân vị không cộng được).
- **Tải đồng thời (stub generator, bỏ cache, có/không re-rank):** không re-rank: 1/5/10 worker → 3.9 / 11.9 / 7.6 req/s, P95 0.33 / 0.85 / 1.70 s; có re-rank: 1/2 worker → 0.05 / 0.10 req/s, P95 22.5 / 43.6 s. Không request nào lỗi. 10 worker chậm hơn 5 vì tranh CPU.
- Kết luận O4: **không đạt** cả hai cấu hình; không re-rank thì phần còn lại là độ trễ LLM hosted.

---

## 5. Kết quả và cách diễn giải

### 5.1 Bảng 5.2 — retrieval trên test (N = 56)

| Arm | Recall@5 [CI] | MRR [CI] | Δ vs BM25 | P95 |
|---|---|---|---|---|
| (1) PostgreSQL FTS | 0.737 [0.621, 0.848] | 0.645 | −11.2 pp, p = 0.006 | 106 ms |
| (2) Okapi BM25 (baseline) | 0.848 [0.759, 0.938] | 0.677 | — | 1 ms |
| (3) Dense bge-m3 | 0.783 [0.670, 0.881] | 0.602 | −6.5 pp, p = 0.25 | 397 ms |
| (4) Hybrid RRF | 0.902 [0.821, 0.973] | 0.707 | +5.4 pp, p = 0.11 | 40 ms |
| **(5) Hybrid + rerank (được chọn)** | **0.866** [0.777, 0.946] | **0.789** | +1.8 pp, p = 0.81 | 27.1 s |
| (6) Hybrid + rerank, câu viết lại | 0.897 [0.821, 0.964] | 0.798 | +4.9 pp, p = 0.38 | 25.3 s |

Tên file tương ứng trong `eval/results/phase3_2026-11-21/final_test_rerank.json`: `bm25_fts`, `bm25`, `dense`, `hybrid`, **`hybrid_rerank_rawq` = arm (5)** (re-rank bằng câu gốc), **`hybrid_rerank` = arm (6)** (re-rank bằng câu viết lại).

Cách nói: "Cả hai mục tiêu tuyệt đối đạt ở **ước lượng điểm**, nhưng cận dưới CI (0.777, 0.691) dưới mục tiêu nên *chưa đạt với độ tin cậy*. Mục tiêu tương đối +10 điểm **không đạt**. Hybrid + re-rank xếp đúng đoạn lên cao hơn BM25 (MRR +0.11) nhưng không tìm được nhiều đoạn đúng hơn trong top 5. So với `ts_rank` của Postgres — bộ từ vựng gốc của thiết kế — hybrid hơn 13–17 điểm, nghĩa là nhiều thứ gọi là 'lợi ích hybrid' thực ra do baseline yếu."

Chuyện lựa chọn cấu hình: trên dev, chấm bằng câu gốc cho Recall@5 cao hơn (0.868 so 0.843) nên chọn arm (5); trên test arm (6) nhỉnh hơn nhẹ cả hai chỉ số (trong khoảng tin cậy) và **không đổi lựa chọn sau khi thấy test** — đây là kỷ luật thực nghiệm đáng nêu.

### 5.2 Bảng 5.3 — tiến trình trên dev (Recall@5 / MRR; hybrid)

| Cấu hình | N | BM25 | Dense | Hybrid |
|---|---|---|---|---|
| Gốc: FTS + MiniLM, xlsx→PDF, w_dense = 1 | 82 | 0.787/0.694 | 0.366/0.341 | 0.582/0.556 |
| + Okapi BM25 trong fusion, w = 1 | 82 | 0.787 | 0.366 | 0.618/0.558 |
| \+ giảm w_dense = 0.2 | 82 | 0.787 | 0.366 | 0.806/0.659 |
| + bge-m3, w = 0.7 | 84 | 0.751/0.680 | 0.603/0.565 | 0.764/0.702 |
| + native xlsx, k = 20, w = 0.5 | 87 | 0.803/0.687 | 0.621/0.513 | 0.843/0.672 |
| + bge-reranker (câu gốc) | 87 | 0.803 | 0.621 | **0.868/0.791** |

Hãy kể bảng này như một **câu chuyện gỡ lỗi**: từ 0.58 (kém hơn BM25 thuần 0.79) lên 0.87. Lưu ý chung: re-chunk làm thay đổi N và baseline giữa các hàng, nên chỉ so sánh *trong cùng một hàng* là chắc chắn; một số hàng đổi nhiều hơn một thiết lập.

### 5.3 Ba lỗi cấu hình (kết luận dễ chuyển giao nhất)
1. **Encoder:** MiniLM tiếng Anh cắt 66% chunk ở 256 word-piece → dense Recall@5 0.37 (bge-m3: 0.60–0.78).
2. **Trộn sai:** `ts_rank` (không phải BM25) với dense cùng trọng số khiến ranker yếu đẩy lùi kết quả từ vựng đúng; chỉ giảm w_dense đã đáng tới +19 điểm với encoder cũ.
3. **Excel qua PDF:** mất tên sheet và ranh giới hàng; sang native indexing thì số khớp gold mơ hồ từ 34 xuống 0.

### 5.4 Phân tích lỗi (dev, hybrid không re-rank, N = 87)
- Mọi gold chunk đều nằm trong top 50 ứng viên; nhưng chỉ 47 câu có gold ở hạng 1, 28 ở hạng 2–5, 12 dưới hạng 5 → **vấn đề là thứ tự, không phải độ phủ** (đúng chỗ re-rank phát huy).
- Multi-turn: 4/18 câu (22%) không có gold trong top 5, so với 7/57 lookup (12%) — rewriter chỉ thêm lịch sử khi câu rất ngắn hoặc có đại từ.
- Câu cần 2–3 chunk (15/87): 4 câu chỉ tìm được một phần.
- Câu *date* gần như không được chấm (lỗi định dạng ngày ở `resolve_gold`).

### 5.5 Đối chiếu RQ và O (mục 7.3, bảng Objectives and results)
| | Mục tiêu | Kết quả | Trạng thái |
|---|---|---|---|
| O1 Hệ thống | Dịch vụ RAG container + trích dẫn + UI | Next.js 16 + FastAPI + Postgres/pgvector + MinIO, 7 dịch vụ | Đạt |
| O2 Retrieval | R@5 ≥ 0.85, MRR ≥ 0.75, ≥ +10 điểm so BM25 | 0.866 / 0.789 / +1.8 (p=0.81) | Một phần |
| O3 Sinh | Faithfulness ≥ 0.90, relevancy ≥ 0.85 | 0.957 (đạt) / 0.820 (chưa) | Một phần |
| O4 Độ trễ | P95 ≤ 6 s dưới tải | 44.3 s (có re-rank), ≈ 8.4 s (không) | Chưa đạt |
| O5 Con người | ≥ 85% acceptable, κ ≥ 0.60, 5 người × 50 câu | 94.7% (1 người, 19 câu), không κ giữa người | Một phần |

- **RQ1:** có điều kiện — xếp hạng tốt hơn (MRR), nhưng không tìm thêm nhiều đoạn đúng (Recall@5 +1.8, ns).
- **RQ2:** trả lời tốt về trung thực (faithfulness) và từ chối (72%/91.5%), trên mẫu nhỏ, một judge, một người chấm; relevancy chưa đạt do prompt không giới hạn độ dài/trọng tâm (hướng sửa: ràng buộc độ dài/bám câu hỏi trong prompt).
- **RQ3:** chỉ ở mức retrieval (rewriter giúp BM25 hại dense; cross-encoder đa ngữ lớn +0.08 đến +0.12 MRR; cross-encoder tiếng Anh/nhỏ làm kém hơn). Ablation mức câu trả lời (`no_rewrite`, `no_rerank`, `llm_rewrite`, `bm25_only`, `dense_only`, `naive_rag` trong `evaluation/ablations.py`) **đã cài, chưa chạy**: cần hàng nghìn lời gọi LLM, vượt quota 20 request/ngày/model.

---

## 6. Bản đồ code → chương báo cáo

| Chức năng | File chính (`backend/src/ragapp/`) | Chương |
|---|---|---|
| Cấu hình, mọi tham số `RAGAPP_*` | `core/config.py` | 4.2.2 (bảng cấu hình) |
| Dựng pipeline từ cấu hình | `orchestration/factory.py` | 4 |
| Luồng truy vấn, SSE | `modules/query_pipeline/pipeline.py`, `router.py` | 3.3 |
| Cache | `modules/query_pipeline/cache.py` | 3.3/6 |
| Ý định | `modules/query_pipeline/intent_classifier.py` | 3.3 |
| Viết lại truy vấn | `rewriting/prompt_rewriter.py`, `llm_rewriter.py` | 3.3.1 |
| Lọc quyền | `modules/retrieval/access_filter.py`, `repository.py` | 2.3, 3.3.2 |
| BM25 thật / FTS | `lexical_bm25.py` / `bm25_retriever.py` | 3.3.2 |
| Dense | `dense_retriever.py`, `embedding/sbert_embedder.py` | 3.3.2 |
| Hybrid + RRF | `hybrid_retriever.py`, `fusion.py` | 3.3.3, 4.2.3 |
| Re-rank | `reranking/cross_encoder_reranker.py` | 3.3.3 |
| Guardrail | `modules/query_pipeline/guardrail.py`, `generation/guardrail.py` | 3.3.4 |
| Sinh, prompt, provider | `generation/service.py`, `modules/generation/*` | 3.3.4, 4.2.1 |
| Trích dẫn | `modules/citations/{mapper,locator,formatter,verifier}.py` | 2.2.3, 3.3.4 |
| Ingestion, chunking | `modules/ingestion/{pipeline,ir,parsers/*,chunking/*}.py` | 3.2 |
| Lược đồ | `modules/*/models.py`, `alembic/versions/` | 3.4 |
| Xác thực/quyền | `core/security.py`, `core/rbac.py`, `core/policy_engine.py`, `modules/auth/*` | 2.3 |
| Đánh giá | `evaluation/{retrieval_metrics,stats,abstention,resolve_gold,run_experiments,ablations,ragas_run,injection_eval}.py`, `evaluation/human_eval/*` | 5 |
| Script chạy & kết quả | `eval/scripts/*`, `eval/results/phase3_2026-11-21/*.json` | 5 |
| Tài liệu quy trình | `docs/EVAL_PROTOCOL.md`, `docs/THREAT_MODEL.md`, `docs/DATASET.md`, `docs/REPRODUCE.md` | 5, 6 |

Tái lập số liệu: `python -m ragapp.evaluation.run_experiments --dataset ../eval/datasets/<resolved>.jsonl --k 5 --rerank --out ...` (xem `docs/REPRODUCE.md`, `eval/results/phase3_2026-11-21/README.md`, bảng "Where each reported number comes from").

---

## 7. Điểm yếu và chỗ báo cáo lệch code — nên biết trước khi bị hỏi

1. **Nhãn silver, 1 người + 1 LLM audit.** Không có kappa giữa hai người. LLM soạn câu hỏi, rồi LLM khác audit: có thể thiên lệch cùng chiều.
2. **Mẫu nhỏ.** 56 câu retrieval, 19 câu sinh — hầu hết chênh lệch trong khoảng tin cậy chứa 0.
3. **Corpus một dự án, một công ty;** người chấm là nhân viên công ty đó.
4. **Tokenizer "Vietnamese-aware" (mục 3.3.2).** Thực tế chỉ NFC + `\w+`; không tách từ ghép (pyvi không phải dependency, `segment_vi=False`). Cách nói an toàn: "chuẩn hoá Unicode NFC, tách theo từ; chưa dùng tách từ ghép tiếng Việt". *(Đề xuất sửa câu này trong báo cáo.)*
5. **K1 = 50 vs thực tế 100/retriever** trước khi cắt — xem §3.5.
6. **Hai sigmoid** trong guardrail làm thang tin cậy bị nén [0.5, 0.73]; τ = 0.51 ≈ xác suất cross-encoder ≈ 0.04.
7. **Aggregate boost** ("Master Summary", "Báo Cáo Tổng Hợp") và danh sách miền email công ty trong cấu hình là **đặc thù** — tắt khi đánh giá; không có trong số liệu báo cáo.
8. **Các tính năng khai báo nhưng chưa có:** `hierarchical_semantic` chunking, `colbert` reranker, adapter Ollama/vLLM, thông số GPU. Báo cáo đã ghi là future work.
9. **Citation verifier và prompt-injection:** có công cụ, **không có số liệu** trong báo cáo.
10. **Độ trễ ước lượng:** P95 "không re-rank" là chặn trên từ cộng phân vị; generation chưa đo dưới tải (free tier).
11. **Tỉ lệ chuyển giao:** tham số tinh chỉnh (k = 20, w = 0.5, τ = 0.51) là của corpus này; sang corpus/encoder khác phải chọn lại.
12. **Câu hỏi date không được chấm** do lỗi định dạng ngày trong `resolve_gold`.
13. **Trích dẫn nhạy cảm:** tên công ty xuất hiện trong báo cáo (người chấm làm ở đó, "TGL Solutions"); chắc chắn công ty đồng ý.
14. **Lưu ý xây dựng:** Tên "construction digital transformation" chỉ đúng nghĩa *tài liệu dự án phần mềm cho nền tảng đặt hàng vật liệu xây dựng*, không phải tài liệu thi công — thống nhất với giảng viên cách diễn đạt.

---

## 8. Bộ câu hỏi phản biện và gợi ý trả lời

**A. Động cơ và thiết kế**
1. *Vì sao RAG chứ không fine-tune LLM?* Tài liệu riêng, thay đổi liên tục, cần trích dẫn nguồn và phân quyền theo từng tài liệu; fine-tune không trích dẫn được, không thu hồi quyền, tốn kém và lỗi thời. RAG cho cập nhật tức thì bằng re-index.
2. *Vì sao tự ráp mà không dùng LangChain/LlamaIndex?* Muốn mỗi khối đứng sau interface nhỏ, đo/tắt được từng khối, kiểm soát chính xác chỗ lọc quyền trong SQL; framework che mất các điểm này. (Kiến trúc modular theo phân loại của Gao et al. 2023.)
3. *"Modular" cụ thể là gì?* `Retriever`, `Reranker`, `QueryRewriter`, `LLMProvider` là các Protocol; `build_query_pipeline` ráp theo cấu hình; `ablations.py` hoán đổi từng khối.
4. *Đóng góp mới là gì?* Thiết kế lọc quyền trước khi chấm điểm, ingestion giữ toạ độ (sheet/range) và quan trọng nhất là chẩn đoán thực nghiệm 3 lỗi trên dữ liệu hỗn ngữ dạng bảng.

**B. Retrieval**
5. *Vì sao dùng hybrid?* BM25 mạnh ở mã/định danh, dense mạnh ở paraphrase; trên corpus này kết quả hybrid > mỗi nhánh riêng (0.902 so 0.848 và 0.783), dù chênh vs BM25 chưa có ý nghĩa thống kê.
6. *Vì sao RRF mà không cộng điểm chuẩn hoá?* Hai thang điểm không so sánh được và phân phối khác nhau; RRF chỉ dùng hạng, không cần tham số hiệu chuẩn, ổn định với outlier.
7. *Vì sao k = 20, w_dense = 0.5?* Chọn bằng sweep trên dev (k ∈ {20,60}, w ∈ {1.0,0.7,0.5,0.3}); dense yếu hơn BM25 trên corpus này nên cần trọng số nhỏ hơn.
8. *Vì sao bge-m3?* Đa ngữ (Việt/Nhật/Anh), 8k token đầu vào, tránh cắt cụt 66% chunk; thay MiniLM nâng dense Recall@5 từ 0.37 lên 0.60–0.78.
9. *HNSW hay IVFFlat?* HNSW không cần huấn luyện, hoạt động đúng với bảng nhỏ và (với iterative scan) vẫn đủ kết quả dưới bộ lọc; IVFFlat `lists=100`, `probes=1` trên bảng gần rỗng trả 1/50 hàng.
10. *Lọc quyền có làm ANN thiếu kết quả không?* Có nguy cơ vì HNSW lọc sau khi duyệt `ef_search`; dùng `hnsw.iterative_scan = strict_order` để duyệt tiếp cho đủ top_k.
11. *Vì sao BM25 trong bộ nhớ?* Để có BM25 thật (Postgres FTS không phải BM25) và để IDF chỉ tính trên chunk được phép; đổi lại phải nạp chunk của dự án theo mỗi phạm vi quyền → chỉ hợp corpus cỡ này.
12. *Rewriter có thật sự có ích?* Với BM25 có (+3.5 điểm dev), với dense hại (−2.5). Nên dùng câu viết lại để truy hồi và câu gốc để re-rank. Đây là kết quả RQ3 ở mức retrieval.
13. *Vì sao re-rank làm Recall@5 giảm?* Cross-encoder xếp lại 20 ứng viên đầu: gold lên hạng 1 nhiều hơn (MRR 0.707 → 0.789), nhưng vài gold khác bị đẩy ra ngoài top 5. Quyết định quan trọng hơn phụ thuộc generator nhận 15 passage chứ không phải 5.
14. *Vì sao 20 ứng viên chứ không 50?* Chi phí tuyến tính theo số cặp; ≈ 20–27 s/câu trên CPU. Phần còn lại giữ thứ tự RRF để không mất recall phía sau.
15. *Vì sao hơn BM25 chỉ +1.8 điểm và p = 0.81?* BM25 rất mạnh vì câu hỏi chứa mã màn hình và nhãn UI nguyên văn; 56 câu quá ít để phân biệt; CI [−8.5, 12.1] chứa 0. Kết luận trung thực: chưa chứng minh ưu thế về recall; có ưu thế về MRR.
16. *Lợi thế thật của dense/re-rank nằm ở đâu?* Ở câu paraphrase/đa lượt, nơi BM25 bỏ sót; nhưng bộ test không đủ để kiểm định riêng nhóm này (chỉ có phân tích lỗi mô tả).

**C. Từ chối và sinh**
17. *Guardrail hoạt động thế nào, τ chọn ra sao?* Lấy điểm đoạn đứng đầu; dưới τ thì không gọi LLM. Quét τ trên dev, chọn F1 tốt nhất với ràng buộc ≥ 90% câu trả lời được vẫn được trả lời → 0.51. Test: 72% câu không trả lời được bị từ chối, 91.5% câu trả lời được vẫn trả lời.
18. *Sao precision = recall = 0.722?* Vì số câu bị từ chối đúng bằng số câu không trả lời được (18), nên mẫu số giống nhau.
19. *Vì sao τ = 0.51 mà thang tin cậy chỉ từ 0.5?* Cross-encoder đã xuất xác suất và guardrail bọc thêm một sigmoid; confidence ∈ [0.5, 0.73]; τ ≈ p = 0.04. Đây là hạn chế đã ghi nhận.
20. *Làm sao biết câu trả lời không bịa?* Ràng buộc prompt (chỉ dùng nguồn, trích `[n]`), từ chối khi bằng chứng yếu, kiểm tra faithfulness (0.957 bằng LLM judge trên 19 câu), người chấm 19/19 đúng. Verifier tự động có sẵn nhưng chưa có số liệu.
21. *LLM judge có đáng tin?* Không tuyệt đối: một judge, khác nhà cung cấp với generator, có người đối chiếu 19 câu (khớp 84%). Ghi trong giới hạn.
22. *Vì sao answer relevancy chỉ 0.82?* Câu trả lời dài, thêm nội dung ngoài câu hỏi; prompt không giới hạn độ dài/trọng tâm. Đây là vấn đề prompt, không phải retrieval; cách sửa: ràng buộc "chỉ trả lời đúng điều được hỏi".
23. *Prompt injection qua tài liệu thì sao?* Prompt coi nguồn là dữ liệu không đáng tin và cấm làm theo lệnh bên trong; có bộ 12 ca và công cụ đo tỉ lệ tấn công thành công, nhưng **chưa báo cáo kết quả**.
24. *Dữ liệu confidential có rời hệ thống không?* Embedding chạy cục bộ; nhưng khi sinh câu trả lời, các passage được truy hồi gửi tới nhà cung cấp LLM. Với tài liệu mật cần endpoint tự host (chưa triển khai) — ghi trong threat model.

**D. Bảo mật**
25. *Vì sao lọc trước khi chấm điểm?* Post-filter có thể rỗng kết quả, để đoạn cấm ảnh hưởng thứ hạng/IDF/fusion (rò gián tiếp); pre-filter làm đoạn cấm không bao giờ thành ứng viên.
26. *Có kiểm chứng không?* Unit test cho dựng filter và quyền dự án; chưa có kiểm thử rò rỉ đối kháng; timing side-channel ngoài phạm vi.
27. *Cache có rò giữa người dùng không?* Khoá cache gồm project, epoch tài liệu và tập tag được phép → không dùng chung kết quả giữa các quyền; epoch vô hiệu hoá khi tài liệu đổi.

**E. Dữ liệu và đánh giá**
28. *Nhãn "silver" nghĩa là gì, có đáng tin?* LLM soạn, script kiểm trích nguyên văn (194/194), 1 người + 1 LLM audit (L1 91.5%, L2 86.4% theo người). Không phải gold hai người + phân xử như kế hoạch; ghi rõ là hạn chế.
29. *Chống rò rỉ test thế nào?* Chia 60/40 phân tầng seed 42; mọi lựa chọn (encoder, k, w, reranker, τ) trên dev; test chạy một lần và không đổi lựa chọn sau khi xem.
30. *Vì sao 56 chứ không phải 77 câu test?* 77 gồm 18 câu không trả lời được + 59 trả lời được; 3 câu trả lời được không map được evidence sang chunk (chủ yếu ô ngày) → loại, không đoán → 56.
31. *Vì sao Cohen's κ không dùng cho 5 người?* Cohen chỉ cho 2 người; ≥ 3 người dùng Fleiss/Krippendorff. Luận văn chỉ có 1 người chấm câu trả lời nên không có κ giữa người.
32. *Hiện tượng κ = −0.067 ở nhãn U?* Nghịch lý κ khi gần như mọi nhãn cùng một giá trị (15/16 cùng hợp lệ nhưng khác câu): p_e cao khiến κ vô nghĩa; đọc đồng thuận thô 0.875.
33. *Vì sao dùng bootstrap, không t-test?* Mẫu nhỏ, phân phối điểm Recall không chuẩn; bootstrap ghép cặp theo câu không đòi giả định phân phối.
34. *Người chấm có thiên vị không?* Làm ở công ty viết tài liệu → hiểu ý đồ, có thể dễ dãi; ghi ở Construct Validity; không tham gia xây hệ thống.
35. *Vì sao RQ2 chỉ 19 câu?* Quota Gemini free tier 20 request/model/ngày; dùng 20 câu đầu của test, 1 câu bị từ chối; judge Claude. Hướng mở rộng: runner tự tiếp tục `rq2_daily.sh`.

**F. Độ trễ và triển khai**
36. *Vì sao không đạt 6 giây?* Re-ranker multilingual lớn chạy CPU mất ≈ 20 s; không re-rank thì độ trễ do LLM (P95 ≈ 8.4 s). Cần GPU, rút ứng viên (10 × 256 token) hoặc reranker chưng cất.
37. *P95 "không re-rank" lấy đâu ra?* Cộng P95 truy hồi (0.04) với P95 sinh (8.3) — chỉ là ước lượng chặn trên vì phân vị không cộng được.
38. *Hệ thống có triển khai được thật?* Docker Compose 7 dịch vụ; CI kiểm lint/type/migration/test/build; nhưng chưa tải thật với người dùng và chưa có lock file phụ thuộc.

**G. Câu "bẫy"**
39. *Báo cáo nói "citation-verified"?* Hãy trả lời: hệ thống ánh xạ marker `[n]` đến chunk và locator; verifier hậu kiểm là tuỳ chọn, mặc định tắt, chưa có số liệu → không khẳng định đó là kết quả đo.
40. *Tại sao tên "construction"?* Miền: dự án chuyển đổi số cho nền tảng đặt hàng vật liệu xây dựng; dữ liệu là tài liệu phần mềm (spec màn hình, hand-over, báo cáo hiệu năng, bảo mật).
41. *Điều gì nếu corpus lớn gấp 100 lần?* BM25 trong bộ nhớ không còn phù hợp (chuyển `fts` hoặc engine BM25 ngoài), HNSW vẫn ổn, re-rank vẫn chỉ 20 cặp, nhưng phải chọn lại k/w/τ và đánh giá lại.
42. *Nếu làm lại, bạn đổi gì?* Gán nhãn hai người độc lập ngay từ đầu; chạy ablation mức câu trả lời; GPU cho reranker; tách từ ghép tiếng Việt; đo prompt injection và citation verifier; thêm câu paraphrase/đa lượt để kiểm tra giá trị của dense/re-rank.

---

## 9. Bảng số cần thuộc

- Corpus: 5 tài liệu, 32 đơn vị (27 sheet), ≈ 84k ký tự; confidential: handoff + security.
- Bộ câu hỏi 194: 95 lookup / 21 aggregate / 10 date / 31 multi-turn / 37 unanswerable (41 cần từ chối = 21.1%). Dev 117 / test 77. Chấm retrieval: dev 87, test 56 (gold map được). Test 77 = 59 answerable + 18 unanswerable.
- Cấu hình: bge-m3 1024-d; HNSW m=16, ef_c=64; BM25 `rank_bm25`; RRF k=20, w=[1.0, 0.5]; K1=50; rerank 20 ứng viên, 512 token, K2=15; τ=0.51; chunk 300 token (structure-aware) / 384 + 15% (fixed).
- Test retrieval: BM25 0.848/0.677; hybrid 0.902/0.707; **chọn 0.866/0.789**; Δ+1.8 pp, p=0.81; FTS 0.737/0.645.
- Dev chọn cấu hình: hybrid 0.843/0.672 → rerank 0.868/0.791.
- Từ chối (test): 18/18 từ chối; precision=recall=0.722; 13/18 đúng; 5/59 nhầm; 91.5% trả lời được vẫn trả lời. Dev: precision 0.640, recall 0.696, 90.4%.
- RQ2: 19 câu, 110 claim, 106 đúng (96.4%), 16/19 câu hoàn toàn trung thực; faithfulness 0.957 [0.905, 1.000]; relevancy 0.820 [0.795, 0.843].
- Người chấm: 19/19 đúng; 18/19 trích dẫn hỗ trợ; helpfulness 4.89; acceptable 94.7%; khớp judge 16/19 (84%).
- Audit nhãn: L1 54/59 (người), 51/59 (LLM), thô 0.915, κ 0.57; L2 51/59 vs 47/59, thô 0.932, κ 0.76; U 15/16 cả hai, thô 0.875, κ −0.067.
- Latency tuần tự: rewrite 0; truy hồi P50 0.32 s; re-rank P50 22.8 s/P95 38.0; sinh P50 5.4/P95 8.3; end-to-end P50 33.3/P95 44.3; không re-rank P50 ≈ 5.4, P95 ≲ 8.4. Tải: không re-rank 3.9/11.9/7.6 req/s ở 1/5/10 worker; có re-rank 0.05/0.10 req/s ở 1/2 worker.
- Phân tích lỗi (dev): hạng 1: 47; hạng 2–5: 28; > 5: 12; multi-turn 4/18 trượt; lookup 7/57; nhiều chunk 15/87.
- Ba lỗi: encoder cắt 66% chunk @256 wp; FTS vs BM25 (đến +19 điểm nhờ hạ w_dense); xlsx→PDF (34 → 0 khớp mơ hồ).
- Quy trình: 183 unit test; 7 dịch vụ Docker; 16 tuần / sprint 2 tuần; Alembic tới 0018.

---

## 10. Gợi ý bố cục thuyết trình (≈ 20 phút) và demo

1. **Vấn đề** (2 phút): tài liệu dự án hỗn ngữ, bảng Excel, phân quyền; LLM bịa, tìm từ khoá trả file.
2. **Kiến trúc** (3 phút): sơ đồ 5 khối + lọc quyền trong SQL. Nhấn: mỗi khối thay/đo riêng.
3. **Điểm kỹ thuật** (5 phút): (a) ingestion giữ toạ độ → trích dẫn tới ô; (b) lọc quyền trước khi chấm điểm; (c) RRF có trọng số; (d) guardrail.
4. **Đánh giá** (6 phút): bộ dữ liệu silver + quy trình dev/test; bảng 5.2; câu chuyện 3 lỗi (bảng 5.3); từ chối; trung thực.
5. **Giới hạn và kết luận** (3 phút): mục tiêu nào đạt/chưa; vì sao; hướng tiếp theo (GPU reranker, gán nhãn hai người, ablation mức câu trả lời, endpoint tự host).
6. **Demo (3 phút, nếu được):** đặt câu "Các ràng buộc upload file của order là gì?" → xem tuần tự stage, mở panel trích dẫn tô sáng hàng; sau đó đặt câu ngoài corpus ("Hệ thống có gửi SMS không?") để xem từ chối; đổi tài khoản không có quyền `confidential` để thấy tài liệu hand-over không bao giờ xuất hiện.

**Lộ trình ôn 3 ngày:** Ngày 1: §1–3 (hiểu khối, vẽ lại sơ đồ từ trí nhớ, tự tính ví dụ RRF). Ngày 2: §4–5 (thuộc bảng số, tự giải thích κ, bootstrap, nghịch lý κ). Ngày 3: §7–8 (nói to câu trả lời cho từng câu phản biện, tập thừa nhận hạn chế một cách chủ động).
