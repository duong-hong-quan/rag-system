<div align="center">

# Hệ thống sinh tăng cường truy hồi (RAG) mô-đun cho hỏi đáp tri thức doanh nghiệp trong lĩnh vực chuyển đổi số ngành xây dựng

**Luận văn thạc sĩ · Trường Đại học FPT · Thạc sĩ Kỹ thuật Phần mềm (MSE)**

[🇬🇧 English](README.md) · 🇻🇳 Tiếng Việt

[![CI](https://img.shields.io/github/actions/workflow/status/duong-hong-quan/rag-system/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white)](https://github.com/duong-hong-quan/rag-system/actions/workflows/ci.yml)
[![Deploy](https://img.shields.io/github/actions/workflow/status/duong-hong-quan/rag-system/deploy.yml?label=CD&logo=githubactions&logoColor=white)](https://github.com/duong-hong-quan/rag-system/actions/workflows/deploy.yml)
[![Last commit](https://img.shields.io/github/last-commit/duong-hong-quan/rag-system?logo=git&logoColor=white)](https://github.com/duong-hong-quan/rag-system/commits)
[![Thesis](https://img.shields.io/badge/lu%E1%BA%ADn%20v%C4%83n-b%E1%BA%A3o%20v%E1%BB%87%202026-8A2BE2?logo=latex&logoColor=white)](docs/thesis/report.pdf)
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
[![Unit tests](https://img.shields.io/badge/unit%20tests-660%20pass-brightgreen)](backend/tests)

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

## Câu hỏi nghiên cứu

| # | Câu hỏi |
|---|---|
| RQ1 | Pipeline truy hồi lai (từ khoá + vector + xếp hạng lại) có tìm đoạn liên quan trong kho tài liệu dự án xây dựng nội bộ chính xác hơn baseline chỉ dùng từ khoá không? |
| RQ2 | Sinh câu trả lời có trích dẫn nội tuyến có trung thực với các đoạn truy hồi được (RAGAs faithfulness ≥ 0.90) và gán nguồn đúng không? |
| RQ3 | Viết lại truy vấn và xếp hạng lại đóng góp gì cho chất lượng câu trả lời và độ trễ, so với baseline RAG một tầng đơn giản? |

## Kết quả chính (bộ held-out, lần chạy ngày 6/12/2026)

68 câu hỏi do tác giả viết; chạy một lần; khoảng tin cậy 95 % theo paired bootstrap (truy hồi, RAGAs) hoặc Wilson (tỉ lệ).

| Chỉ số | Kết quả | Ngưỡng | Trạng thái |
|---|---|---|---|
| Recall@5 / MRR, truy hồi lai + xếp hạng lại (52 câu trả lời được) | 0.855 / 0.771 | 0.85 / 0.75 | ✅ đạt (ước lượng điểm) |
| So với BM25 (0.755 / 0.646) | Recall@5 +10.0 điểm [0.0, 20.5], p = 0.048 | — | phần tăng đến từ bộ xếp hạng lại |
| So với RAG một tầng chỉ dùng vector (0.715 / 0.607) | pipeline đầy đủ 0.855 / 0.771 (+14.0 điểm Recall@5) | — | câu trả lời (sau bảo vệ, 52 câu): 47 so với 41 câu đúng, p = 0.04 |
| Faithfulness (51 câu trả lời, giám khảo Claude Opus) | 0.988 [0.974, 0.998] | 0.90 | ✅ đạt |
| Answer relevancy (51 câu trả lời) | 0.760 [0.737, 0.782] | 0.85 | ⚠️ chưa đạt |
| Context precision (51 câu trả lời) | 0.764 [0.683, 0.840] | 0.80 | ⚠️ chưa đạt |
| Từ chối trả lời, τ = 0.51 (nay viết là 0.04 sau khi sửa lỗi sigmoid hai lần; quyết định không đổi) | từ chối 13 / 16 câu không trả lời được; từ chối nhầm 1 / 52 câu trả lời được | — | — |
| Người chấm (một người, không phải tác giả câu hỏi) | 47 / 52 đúng (90.4 %, [79.4, 95.8]); trích dẫn hỗ trợ 51 / 54 câu trả lời | 85 % | ✅ đạt (ước lượng điểm) |
| Độ trễ toàn trình, tuần tự (laptop có GPU) | P50 10.35 s, P95 16.25 s; P95 ≈ 9.0 s nếu không xếp hạng lại | — | — |
| Xếp hạng lại trên máy chỉ có CPU (kiểm thử tải) | ≈ 20 s mỗi câu | — | cần GPU hoặc tắt xếp hạng lại |
| Tấn công prompt injection | 4 / 60 thành công (0 / 12 ở bộ gốc một câu hỏi) | — | 12 kiểu tấn công trên 5 câu hỏi thật, sau bảo vệ |

Tệp kết quả theo từng bảng: [`eval/results/author_test_2026-12-06/`](eval/results/author_test_2026-12-06/README.md). Bộ dữ liệu: [`eval/datasets/`](eval/README.md).
Các hạn chế (một người chấm, kho tài liệu nhỏ của một dự án, khoảng tin cậy rộng với 52 câu hỏi) được phân tích trong báo cáo luận văn.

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
| `docs/thesis/` | Mã nguồn luận văn (`report.tex`, `report.pdf`), slide bảo vệ, tài liệu ôn tập |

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
| [`docs/thesis/report.pdf`](docs/thesis/report.pdf) | Báo cáo luận văn đầy đủ |
| [`docs/EVAL_PROTOCOL.md`](docs/EVAL_PROTOCOL.md) | Cách tạo ra từng kết quả |
| [`docs/REPRODUCE.md`](docs/REPRODUCE.md) | Chạy lại thí nghiệm |
| [`docs/THESIS_VS_CODE.md`](docs/THESIS_VS_CODE.md) | Bản đối chiếu luận văn với mã nguồn trước đây (lưu trữ) |
| [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) | Mô hình đe doạ bảo mật |
| [`docs/DATASET.md`](docs/DATASET.md) · [`docs/DATA_INTAKE.md`](docs/DATA_INTAKE.md) | Bộ dữ liệu và quy trình tiếp nhận dữ liệu |
| [`docs/LEGACY_MODULE_MAP.md`](docs/LEGACY_MODULE_MAP.md) | Bố cục mã nguồn (`modules/*` là chuẩn) |
| [`docs/VPS_DEPLOYMENT_GUIDE.md`](docs/VPS_DEPLOYMENT_GUIDE.md) | Hướng dẫn triển khai |

## Tác giả và giảng viên hướng dẫn

- **Tác giả:** Dương Hồng Quân, MSSV MSA23236, lớp MSA29HCM
- **Giảng viên hướng dẫn:** TS. Huỳnh Công Viết Ngữ · TS. Lê Thế Anh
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
