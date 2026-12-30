<div align="center">

# Hệ thống sinh tăng cường truy hồi (RAG) mô-đun cho hỏi đáp tri thức doanh nghiệp trong lĩnh vực chuyển đổi số ngành xây dựng

**Luận văn thạc sĩ · Trường Đại học FPT · Thạc sĩ Kỹ thuật Phần mềm (MSE)**

[🇬🇧 English](README.md) · 🇻🇳 Tiếng Việt

[![CI](https://img.shields.io/github/actions/workflow/status/duong-hong-quan/rag-system/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white)](https://github.com/duong-hong-quan/rag-system/actions/workflows/ci.yml)
[![Deploy](https://img.shields.io/github/actions/workflow/status/duong-hong-quan/rag-system/deploy.yml?label=CD&logo=githubactions&logoColor=white)](https://github.com/duong-hong-quan/rag-system/actions/workflows/deploy.yml)
[![Last commit](https://img.shields.io/github/last-commit/duong-hong-quan/rag-system?logo=git&logoColor=white)](https://github.com/duong-hong-quan/rag-system/commits)
[![Thesis](https://img.shields.io/badge/lu%E1%BA%ADn%20v%C4%83n-b%E1%BA%A3o%20v%E1%BB%87%202026-8A2BE2?logo=latex&logoColor=white)](docs/thesis/Thesis_Report_MSA23236_DuongHongQuan.pdf)
[![Status](https://img.shields.io/badge/tr%E1%BA%A1ng%20th%C3%A1i-nguy%C3%AAn%20m%E1%BA%ABu%20nghi%C3%AAn%20c%E1%BB%A9u-blue)](docs/EVAL_PROTOCOL.md)

[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](backend/pyproject.toml)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](frontend/package.json)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](frontend/package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](frontend/package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%20%2B%20pgvector-4169E1?logo=postgresql&logoColor=white)](docker-compose.yml)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](docker-compose.yml)
[![Ruff](https://img.shields.io/badge/lint-ruff-D7FF64?logo=ruff&logoColor=black)](backend/pyproject.toml)
[![mypy](https://img.shields.io/badge/types-mypy-2A6DB2)](backend/pyproject.toml)

[![Recall@5](https://img.shields.io/badge/Recall%405-0.855-brightgreen)](eval/results/author_test_2026-12-06/README.md)
[![MRR](https://img.shields.io/badge/MRR-0.771-brightgreen)](eval/results/author_test_2026-12-06/README.md)
[![Faithfulness](https://img.shields.io/badge/Faithfulness-0.988-brightgreen)](eval/results/author_test_2026-12-06/README.md)
[![Prompt injection](https://img.shields.io/badge/prompt%20injection-4%2F60%20th%C3%A0nh%20c%C3%B4ng-yellow)](docs/THREAT_MODEL.md)
[![Unit tests](https://img.shields.io/badge/unit%20tests-674%20pass-brightgreen)](backend/tests)

</div>

---

## Tổng quan

Kỹ sư vận hành các hệ thống chuyển đổi số ngành xây dựng cần câu trả lời chỉ rõ **sheet, dòng hoặc mục** mà thông tin được lấy ra. LLM đa dụng trả lời trôi chảy nhưng không thể trích dẫn nguồn riêng tư và có thể bịa chi tiết, còn tìm kiếm từ khoá chỉ trả về cả tệp.

Repo này chứa mã nguồn triển khai và bộ công cụ đánh giá của luận văn: một dịch vụ **Retrieval-Augmented Generation (RAG) dạng mô-đun** cho tài liệu doanh nghiệp quy mô nhỏ, song ngữ Việt/Anh, nhiều bảng tính, với:

- **Truy hồi lai**: vector (pgvector) + BM25, hợp nhất bằng Reciprocal Rank Fusion (RRF), tuỳ chọn xếp hạng lại bằng cross-encoder.
- **Sinh câu trả lời có trích dẫn trỏ về nguồn**: trích dẫn trỏ về sheet / trang / mục, kể cả lưới bảng tính được dựng lại.
- **Truy hồi theo phân quyền**: lọc theo thẻ truy cập ngay *trong* truy vấn cơ sở dữ liệu, cùng cách ly dữ liệu theo dự án.
- **Cơ chế từ chối trả lời**: hệ thống từ chối khi bằng chứng không đủ thay vì đoán.
- **Viết lại truy vấn** cho các câu hỏi nối tiếp nhiều lượt.
- **Đánh giá tái lập được**: bộ dữ liệu gán nhãn, chỉ số RAGAs, chấm điểm bởi người, kiểm thử tải.

> Luận văn đánh giá trên năm tài liệu của hệ thống OPEN EX Material Order System (khoảng 84 nghìn ký tự, 134 chunk) bằng bộ held-out 68 câu hỏi do tác giả viết tay (52 câu trả lời được, 16 câu không trả lời được), nhãn được commit trước mọi lần chạy hệ thống. Bộ silver 194 câu chỉ dùng trong giai đoạn phát triển và tinh chỉnh.

## Tác động của dự án

Những gì dự án thay đổi cho người bảo trì phải tìm một dòng trong một sheet giữa hàng chục sheet, và những gì dự án đóng góp cho thực tiễn. Mọi con số đều lấy từ phần đánh giá bên dưới.

| Tác động | Bằng chứng |
|---|---|
| **Câu trả lời kiểm chứng được tại nguồn** | 47/52 câu được chấm đúng (90.4 %); trích dẫn hỗ trợ đúng 51/54 câu trả lời. Trích dẫn mở đúng sheet và vùng ô, trang hoặc mục |
| **Đúng nhiều hơn RAG đơn giản** | 47 so với 41 trên 52 câu của thiết kế chỉ dùng vector (+11.5 điểm [1.9, 23.1], p = 0.04), nhờ kết hợp BM25 với tìm kiếm vector |
| **Biết nói "không có thông tin"** | Từ chối 13/16 câu không có đáp án trong tài liệu, chỉ từ chối nhầm 1/52 câu có đáp án |
| **Tài liệu hạn chế không bị lộ qua câu trả lời** | Lọc theo thẻ quyền và dự án *trước* khi tính điểm, nên nội dung người dùng không được đọc bị giữ ngoài prompt (có unit test; chưa có kiểm định độc lập) |
| **Kinh nghiệm cho hệ thống tương tự** | Trên kho tài liệu này, bộ xếp hạng lại cải thiện thứ hạng (MRR 0.657 → 0.771) nhưng không tăng số câu đúng (bật 47, tắt 48), và làm độ trễ trung vị tăng gấp đôi (4.98 s → 10.35 s) |
| **Chạy được như một dịch vụ thật** | Bảy dịch vụ đóng gói container, CI/CD phát hành blue/green, giao diện web song ngữ |

**Chưa đo:** thời gian tiết kiệm được, mức độ sử dụng thực tế, và kết quả trên dự án hoặc bộ tài liệu khác. Với kho tài liệu nhỏ như thế này (84 nghìn ký tự), đưa toàn bộ tài liệu vào prompt cũng trả lời tốt tương đương (50/52); lý do dùng truy hồi ở đây là phân quyền, trích dẫn truy được nguồn và khả năng mở rộng kho tài liệu.

## Câu hỏi nghiên cứu

| # | Câu hỏi |
|---|---|
| RQ1 | Pipeline truy hồi lai (từ khoá + vector + xếp hạng lại) có tìm đoạn liên quan trong kho tài liệu dự án xây dựng nội bộ chính xác hơn baseline chỉ dùng từ khoá không? |
| RQ2 | Sinh câu trả lời có trích dẫn nội tuyến có trung thực với các đoạn truy hồi được (RAGAs faithfulness ≥ 0.90) và gán nguồn đúng không? |
| RQ3 | Viết lại truy vấn và xếp hạng lại đóng góp gì cho chất lượng câu trả lời và độ trễ, so với baseline RAG một tầng đơn giản? |

## Thông số chính (cấu hình đã đánh giá)

| Thông số | Giá trị |
|---|---|
| Mô hình embedding | `BAAI/bge-m3`, 1024 chiều, chỉ mục HNSW cosine |
| Truy hồi từ khoá | Okapi BM25, tính theo từng dự án và phạm vi quyền |
| Chia đoạn | 300 token, theo cấu trúc (mỗi đoạn giữ tên sheet, tiêu đề cột và vùng ô) |
| Hợp nhất | RRF có trọng số, k = 20, trọng số BM25 1.0 / vector 0.5 |
| Số ứng viên K₁ → số đoạn đưa vào LLM K₂ | 50 → 15 |
| Bộ xếp hạng lại | `BAAI/bge-reranker-v2-m3`, 20 ứng viên |
| Ngưỡng từ chối τ | 0.04 khi bật xếp hạng lại (lần chạy của luận văn dùng 0.51 theo thang cũ; quyết định như nhau). Dùng 0.15 khi tắt xếp hạng lại |
| Mô hình sinh | `gemini-3-flash-preview` |

## Kết quả chính

### Lần chạy held-out ngày 6/12/2026

68 câu hỏi do tác giả viết, chạy một lần; khoảng tin cậy 95 % theo paired bootstrap (truy hồi, RAGAs) hoặc Wilson (tỉ lệ).

| Chỉ số | Kết quả | Ngưỡng | Trạng thái |
|---|---|---|---|
| Recall@5 / MRR (52 câu trả lời được) | **0.855 / 0.771** | 0.85 / 0.75 | ✅ đạt (ước lượng điểm) |
| Mức tăng Recall@5 so với BM25 (0.755 / 0.646) | +9.97 điểm [0.0, 20.5], p = 0.048 | +10 (mục tiêu gốc) | ⚠️ hụt sát ngưỡng |
| Faithfulness (51 câu trả lời, giám khảo Claude Opus) | **0.988** [0.974, 0.998] | 0.90 | ✅ đạt |
| Answer relevancy (51 câu trả lời) | 0.760 [0.737, 0.782] | 0.85 | ⚠️ chưa đạt |
| Context precision (51 câu trả lời) | 0.764 [0.683, 0.840] | 0.80 | ⚠️ chưa đạt |
| Câu trả lời đúng, người chấm (một người, không phải tác giả câu hỏi) | **47 / 52** (90.4 %, [79.4, 95.8]) | 85 % | ✅ đạt (ước lượng điểm) |
| Câu trả lời được trích dẫn hỗ trợ đúng | 51 / 54 (94.4 %) | — | — |
| Từ chối trả lời | từ chối 13 / 16 câu không có đáp án; từ chối nhầm 1 / 52 câu có đáp án | — | — |
| Độ trễ toàn trình, từng câu một (laptop có GPU) | P50 10.35 s, P95 16.25 s; nếu tắt xếp hạng lại ≈ 5.0 s và ≈ 9.0 s (ước tính) | P95 6 s (mục tiêu gốc) | ⚠️ chưa đạt |

### Thành phần nào tạo khác biệt (bổ sung sau bảo vệ, 29/12/2026)

Cùng 52 câu hỏi được trả lời với từng cấu hình; Claude chấm mù, không phải người chấm ở bảng trên.

| Cấu hình | Số câu đúng / 52 | p so với pipeline đầy đủ |
|---|---|---|
| Pipeline đầy đủ (15 đoạn) | 47 | — |
| Tắt xếp hạng lại | 48 | 0.72 |
| Bỏ viết lại truy vấn | 47 | 1.00 |
| RAG đơn giản (chỉ dùng vector) | 41 | **0.04** |
| 8 đoạn | 45 | 0.31 |
| 5 đoạn | 43 | **0.03** |
| Toàn bộ tài liệu trong prompt | 50 | 0.26 |

### Tải và bảo mật

| Kiểm thử | Kết quả |
|---|---|
| Thông lượng khi tắt xếp hạng lại (LLM giả lập, máy bàn chỉ có CPU) | khoảng 8 câu/giây từ 5 luồng đồng thời |
| Thông lượng khi bật xếp hạng lại (cùng máy) | khoảng 20 giây một câu, nên dùng tương tác cần GPU hoặc tắt xếp hạng lại |
| Prompt injection | 4/60 lần tấn công thành công trên câu hỏi thật (0/12 ở bộ gốc một câu hỏi) |
| Unit test backend | 674 test đạt; các mô-đun lõi có độ phủ 98.3 % câu lệnh và 93.2 % nhánh (5/12/2026) |

Tệp kết quả: [lần chạy held-out](eval/results/author_test_2026-12-06/README.md) · [phân tích sau bảo vệ](eval/results/post_defense_2026-12-29/README.md) · [kiểm thử tải đầu tiên](eval/results/phase3_2026-11-21/README.md). Bộ dữ liệu: [`eval/datasets/`](eval/README.md).

**Hạn chế:** một người chấm (không tính được độ đồng thuận), năm tài liệu của một dự án, khoảng tin cậy rộng với 52 câu hỏi, và các đoạn truy hồi được gửi tới nhà cung cấp LLM bên ngoài. Chi tiết ở Chương 6 và 7 của [báo cáo luận văn](docs/thesis/Thesis_Report_MSA23236_DuongHongQuan.pdf).

## Kiến trúc

```
            ┌────────────┐   tải lên   ┌────────────────────────────┐
            │  Next.js   │────────────▶│  Nạp tài liệu              │
            │  frontend  │             │  chuyển đổi → chia đoạn →  │
            └─────┬──────┘             │  nhúng vector              │
                  │ câu hỏi            └─────────────┬──────────────┘
                  ▼                                  ▼
         ┌─────────────────┐  lọc theo   ┌────────────────────────┐
         │ Pipeline truy   │◀───────────▶│ PostgreSQL + pgvector  │
         │ vấn: viết lại → │  dự án &    │ MinIO (lưu tệp gốc)    │
         │ truy hồi lai →  │  thẻ quyền  └────────────────────────┘
         │ RRF → rerank →  │
         │ guardrail →     │──▶ câu trả lời + trích dẫn đã phân giải  (sheet / trang / mục)
         │ sinh → trích dẫn│
         └─────────────────┘
```

## Cấu trúc repo

| Đường dẫn | Mô tả |
|---|---|
| `backend/` | Dịch vụ Python / FastAPI: nạp tài liệu, viết lại truy vấn, truy hồi lai, xếp hạng lại, sinh có căn cứ, trích dẫn, xác thực, công cụ đánh giá. Các mô-đun nằm ở `backend/src/ragapp/modules/*` |
| `frontend/` | Giao diện Next.js / React / TypeScript: chat, trích dẫn, tài liệu, thành viên, cài đặt, phản hồi, xuất file. Song ngữ vi/en đầy đủ |
| `services/openproject_sync/` | Dịch vụ đồng bộ OpenProject |
| `infra/` | Dockerfile và Compose (local và production) |
| `eval/` | Bộ dữ liệu, kết quả dạng chỉ số, script đánh giá, kho mini cho CI ([mục lục](eval/README.md)) |
| `docs/` | Quy trình đánh giá, mô hình đe doạ, hướng dẫn tái lập, schema OpenAPI |
| `docs/thesis/` | Mã nguồn luận văn (`report.tex`, `Thesis_Report_MSA23236_DuongHongQuan.pdf`), slide bảo vệ, tài liệu ôn tập |

## Bắt đầu nhanh

**Yêu cầu:** Docker, hoặc Python ≥ 3.11 + Node.js + PostgreSQL 16 có pgvector + MinIO.

```bash
cp .env.example .env        # sau đó điền khoá API của LLM
docker compose up -d --build
```

Hoặc chạy riêng từng dịch vụ:

```bash
# Backend
cd backend
pip install -e ".[dev]"
alembic upgrade head
uvicorn ragapp.main:app --reload

# Frontend
cd frontend
npm install
npm run dev
```

Ở môi trường production (`RAGAPP_ENV=production`), API từ chối khởi động nếu thiếu `RAGAPP_AUTH_JWT_SECRET` (≥ 32 ký tự).

## Kiểm tra chất lượng

Chạy toàn bộ trước khi push:

```bash
./scripts/verify-all.sh
```

| Phần | Kiểm tra |
|---|---|
| Backend | `ruff check src tests` · `mypy src` · `alembic upgrade head --sql` · `pytest tests/unit/` |
| Frontend | `npm run lint` · `npm run typecheck` · `npm run build` |

## Tái lập kết quả đánh giá

1. Cài thêm gói eval: `pip install -e ".[dev,eval]"`.
2. Dùng cấu hình đánh giá: `RAGAPP_PIPELINE_FIXED_K=true`, `RAGAPP_AGGREGATE_BOOST_ENABLED=false`, `RAGAPP_RERANKER=cross_encoder`.
3. Làm theo [`docs/EVAL_PROTOCOL.md`](docs/EVAL_PROTOCOL.md); báo cáo được ghi vào `eval/reports/` kèm git hash trong metadata.

Các bước đầy đủ: [`docs/REPRODUCE.md`](docs/REPRODUCE.md).

## Tài liệu

| Tài liệu | Mục đích |
|---|---|
| [`docs/thesis/Thesis_Report_MSA23236_DuongHongQuan.pdf`](docs/thesis/Thesis_Report_MSA23236_DuongHongQuan.pdf) | Báo cáo luận văn đầy đủ |
| [`docs/EVAL_PROTOCOL.md`](docs/EVAL_PROTOCOL.md) | Cách tạo ra từng kết quả |
| [`docs/REPRODUCE.md`](docs/REPRODUCE.md) | Chạy lại thí nghiệm |
| [`docs/THESIS_VS_CODE.md`](docs/THESIS_VS_CODE.md) | Bản đối chiếu luận văn với mã nguồn trước đây (lưu trữ) |
| [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) | Mô hình đe doạ bảo mật |
| [`docs/DATASET.md`](docs/DATASET.md) · [`docs/DATA_INTAKE.md`](docs/DATA_INTAKE.md) | Bộ dữ liệu và quy trình tiếp nhận dữ liệu |
| [`docs/LEGACY_MODULE_MAP.md`](docs/LEGACY_MODULE_MAP.md) | Bố cục mã nguồn (`modules/*` là chuẩn) |
| [`docs/VPS_DEPLOYMENT_GUIDE.md`](docs/VPS_DEPLOYMENT_GUIDE.md) | Hướng dẫn triển khai |

## Tác giả và giảng viên hướng dẫn

- **Tác giả:** Dương Hồng Quân, MSSV MSA23236, lớp MSA29HCM
- **Giảng viên hướng dẫn:** TS. Huỳnh Công Việt Ngữ · TS. Lê Thế Anh
- **Đơn vị:** Trường Đại học FPT, Thạc sĩ Kỹ thuật Phần mềm

## Trích dẫn

```bibtex
@mastersthesis{duong2026modularrag,
  author = {Duong, Hong Quan},
  title  = {A Modular Retrieval-Augmented Generation System for Enterprise
            Knowledge Question Answering in the Construction Digital
            Transformation Domain},
  school = {FPT University},
  year   = {2026},
  type   = {Master's thesis}
}
```

## Giấy phép

Chưa cấp phép mã nguồn mở. Mã nguồn và tài liệu luận văn được cung cấp để phục vụ thẩm định học thuật; vui lòng liên hệ tác giả trước khi tái sử dụng.
