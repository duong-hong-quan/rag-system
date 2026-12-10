# Đối chiếu proposal.tex + report.tex với code (branch `thesis/hardening`)

> **Tài liệu lưu trữ.** Bản đối chiếu này viết cho một phiên bản report cũ; nội dung bên dưới có thể không còn đúng với report hiện tại. Số liệu hiện hành: `eval/results/author_test_2026-12-06/README.md`.

Phạm vi: đã đọc đủ cả 2 file `.tex`; code đã đọc phần backend lõi, config, migrations, CI, compose, i18n. Chưa chạy hệ thống. Ký hiệu: ✅ khớp · ⚠️ lệch (sửa tài liệu hoặc code) · ❌ không có bằng chứng trong repo.

## 1. Vấn đề lớn nhất: số liệu chương 4 và miền dữ liệu

| # | Tài liệu nói | Repo thực tế | |
|---|---|---|---|
| 1 | Corpus xây dựng: 45 tài liệu, 1.840 trang, CSI MasterFormat/FIDIC, tiếng Anh; 120 query có nhãn bởi 2 kỹ sư + 1 phân xử | `eval/datasets/queries.jsonl` = 2 dòng stub (`stub-1`, `stub-2`); `eval/reports/` trống; không có file nhãn, không có kết quả RAGAS/Locust/human-eval nào được commit | ❌ |
| 2 | Bảng 4.1–4.5, κ = 0,67, p < 0,001 | Không có artefact nào trong repo để tái tạo. Trước đợt hardening còn không có runner nào chạy các thí nghiệm này | ❌ |
| 3 | Domain xây dựng | Code/frontend/eval không chứa từ vựng xây dựng. Rewriter chuẩn hoá mã `SCREEN-xxx` và thuật ngữ UI tiếng Việt (login, nút, trường…); prompt nói về ticket/work package/OpenProject; parser XLSX theo sheet/ô; cấu hình `auth_allowed_domains` của một công ty phần mềm | ⚠️ |
| 4 | Corpus tiếng Anh, mô hình `bge-base-en` | Prompt, thông báo abstain, stopword đều tiếng Việt; embedding mặc định `all-MiniLM-L6-v2` (tiếng Anh) | ⚠️ |

Việc cần làm (không thể bỏ qua khi bảo vệ): nếu các con số đến từ lần chạy thật ở nơi khác, đưa **dữ liệu thô** (nhãn, câu trả lời, điểm RAGAS, rating, log locust) vào `eval/reports/` kèm git hash. Nếu chưa chạy, phải trình bày là mục tiêu/dự kiến chứ không phải kết quả. Nếu hệ thống được đánh giá trên corpus phần mềm (screen spec, ticket) thì đề tài, tiêu đề và mô tả corpus phải đổi theo, hoặc phải có corpus xây dựng thật và chạy lại.

## 2. Kiến trúc: tài liệu vs code

| Mục | Tài liệu | Code | |
|---|---|---|---|
| Python | 3.13 | Dockerfile và CI dùng 3.11; `requires-python >= 3.11` | ⚠️ |
| Next.js | 14 | `package.json`: `next ^16.3.0`, React 19 | ⚠️ |
| Embedding | `BAAI/bge-base-en-v1.5`, 768 chiều | mặc định `all-MiniLM-L6-v2`, 384 chiều (`Vector(embedding_dim)`) | ⚠️ |
| Chỉ mục vector | HNSW | `ivfflat (vector_cosine_ops) lists=100` (migration 0001/0002) | ⚠️ |
| Bảng/cột | `document_chunks`, `access_tier`, `query_feedback_logs` | `chunks`, `access_tag` (bảng feedback chưa kiểm) | ⚠️ |
| Lọc quyền trước khi chấm điểm | SQL `WHERE project_id AND access_tier` | đúng ý: `project_id` + `access_tag IN (...)` trong cả FTS lẫn vector | ✅ |
| RRF k=60 | có | có (nay có trọng số) | ✅ |
| K1=50 / K2=20 / K3=5 | pool 50 → rerank 20 → 5 passage | pool ≥50 (production nới), rerank cắt 8–15 passage cho generator; không có bước shortlist 20 | ⚠️ |
| Cross-encoder | MiniLM-L6 ms-marco | cùng model, nhưng **mặc định `RAGAPP_RERANKER=identity`** (`config.py`, `.env.example`, `.env.production.example`) | ⚠️ |
| τ = 0,42 "hiệu chỉnh trên validation" | có | mặc định 0,01, docstring ghi "UNCALIBRATED"; guardrail trộn 3 thang điểm; nhánh cross-encoder dùng τ=0,15 khi τ<0,05; không có artefact hiệu chỉnh | ❌ |
| Rewriter | mở rộng viết tắt AEC (ITP, RFI), bỏ lời mở đầu, trả 2 đầu ra (dense + keyword) | mở rộng ngày, mã SCREEN, thuật ngữ UI Việt–Anh, bỏ stopword Việt; 1 truy vấn đầu ra; không có ITP/RFI/BOQ | ⚠️ |
| Chunking | cố định 512/64 + phân đoạn ngữ nghĩa phân cấp (ngưỡng 2,5σ) | cố định 384 token, overlap 15%; `StructureAwareChunker` (300 token, dùng khi parser tạo block); `HierarchicalSemanticChunker` = `NotImplementedError` | ❌ |
| LLM providers | GPT-4o, Claude 3.5, Ollama (Llama 3.1, Qwen 2.5), "fully on-premise" | Anthropic, OpenAI, **Gemini** (mặc định trong file production mẫu), stub; không có adapter Ollama/tự host | ⚠️ |
| Snippet `BaseLLMProvider(ABC)` và `retrieve_hybrid` | như code mẫu | thực tế `LLMProvider` là Protocol (`complete`/`stream`); lai ghép nằm ở `HybridRetriever` + `QueryPipeline` | ⚠️ |
| Docker | 4 dịch vụ | 7: postgres, minio, gotenberg, backend, openproject-sync, frontend, nginx | ⚠️ |
| i18n EN/VI | parity 100% | 1.065 key mỗi file, không lệch | ✅ |
| CI gate | ruff, mypy, alembic dry-run, pytest, eslint, tsc, build | đúng trong `ci.yml` | ✅ |
| Proposal: coverage ≥ 80%, SAST/dependency scan | có | CI chạy `--cov` nhưng **không có ngưỡng**; không có bước SAST/audit | ❌ |
| CoVe "employed" (report §2.3) | dùng | không có CoVe; trước hardening không có kiểm chứng citation, nay có `citation_verify` (lexical/LLM, mặc định tắt) — không phải CoVe | ⚠️ |
| "Citation-verified" (từ khoá, abstract) | có | chỉ có ánh xạ marker; verifier mới là tuỳ chọn, chưa có số liệu | ⚠️ |

Có trong code nhưng report không nhắc (nên đưa vào phạm vi/đóng góp hoặc nói rõ là ngoài phạm vi): parser và citation theo ô/sheet XLSX (+ Gotenberg Excel→PDF), đồng bộ OpenProject, project/RBAC/thành viên, thông báo, hội thoại đa lượt, cache truy vấn theo tenant, intent classifier (aggregate vs point), heuristic "Master Summary".

## 3. Mâu thuẫn nội bộ trong report.tex

1. Abstract: p < 0,01; §4.2 và Bảng 5.1: p < 0,001. "paired t-test" không có trong code; nên dùng paired bootstrap (đã có `evaluation/stats.py`).
2. Bảng 4.5: P95 tổng 4,82 s **đúng bằng tổng các P95 từng stage** (0,38+0,49+0,04+1,05+0,02+2,84). Phân vị không cộng được; phải tính P95 từ mẫu end-to-end.
3. Ablation: bỏ rerank giảm 0,96 s nhưng P95 stage rerank là 1,05; bỏ rewrite giảm 0,28 s bằng đúng **mean** của stage. Trộn mean/P95.
4. N = 100 lượt chạy là ít cho P95 (chỉ 5 mẫu trên P95); không nêu mức đồng thời của Locust.
5. Human-eval: "chấp nhận = điểm 4–5" nhưng rubric trong code và proposal là "acceptable or better" (đúng ∧ trích dẫn đúng ∧ helpfulness ≥ 3); chưa nêu κ tính trên thang nào, và 5 reviewer cần Fleiss/Krippendorff hoặc trung bình cặp (Cohen là 2 rater). 88% = 44/50 gợi ý majority-vote nhưng chưa mô tả.
6. Ngày tháng: proposal 15/08/2026 + 16 tuần ≈ 05/12; report ghi nộp 10/2026; git có commit từ 13/08 đến 14/11/2026 (104 commit) — sau ngày nộp ghi trong report.
7. Report chép Proposal nhưng bỏ ColBERT fallback, RAG-Fusion, HyDE (Proposal để là phần mở rộng có điều kiện) mà không giải thích.

## 4. Lỗi định dạng LaTeX

11 dòng dùng `**…**` kiểu Markdown (dòng 697, 744, 746, 823, 830, 856, 914, 952, 953, 1003, 1004) → PDF in ra dấu `*` thừa. Đổi thành `\textbf{…}`.

## 5. Việc nên làm theo thứ tự

1. Quyết định miền dữ liệu thật và nguồn gốc các con số (mục 1). Đây là điều kiện để mọi thứ còn lại có ý nghĩa.
2. Sửa report theo bảng mục 2 (phần tài liệu sai/lệch): Python, Next.js, embedding, ivfflat, tên bảng, K2/K3, rewriter, chunking, provider, số dịch vụ Docker, CoVe/"citation-verified".
3. Hoặc sửa code theo tài liệu (chọn cái rẻ hơn): bật `cross_encoder` làm mặc định, thêm `HierarchicalSemanticChunker`, adapter Ollama, HNSW, hiệu chỉnh τ.
4. Chạy lại thí nghiệm bằng `run_experiments`, `ragas_run`, `abstention`, `locustfile`, `sampler`; commit kết quả; dựng lại các bảng từ file kết quả.
5. Sửa mục 3 và 4.

## Cập nhật 21/11/2026 (sau khi nhận corpus thật)
- Corpus thực tế: tài liệu dự án phần mềm của hệ thống đặt vật liệu xây dựng OPEN EX MOS (5 tệp, ~84k ký tự, tiếng Việt xen tiếng Nhật). Mô tả CSI/FIDIC/45 tài liệu/1.840 trang/120 câu trong bản nháp cũ không khớp và đã được thay trong `report.tex` (xem `docs/DATASET.md`).
- `report.tex` đã sửa phần corpus, rewriter, tóm tắt, mối đe dọa tính hợp lệ; các con số kết quả vẫn là giá trị nháp, được đánh dấu `\pending{}` cho tới khi chạy thật.
