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

[![Recall@5](https://img.shields.io/badge/Recall%405-0.866-brightgreen)](docs/EVAL_PROTOCOL.md)
[![MRR](https://img.shields.io/badge/MRR-0.789-brightgreen)](docs/EVAL_PROTOCOL.md)
[![Faithfulness](https://img.shields.io/badge/Faithfulness-0.957-brightgreen)](docs/EVAL_PROTOCOL.md)
[![Prompt injection](https://img.shields.io/badge/prompt%20injection-0%2F12%20th%C3%A0nh%20c%C3%B4ng-brightgreen)](docs/THREAT_MODEL.md)
[![Unit tests](https://img.shields.io/badge/unit%20tests-506%20pass-brightgreen)](backend/tests)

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
- **Đánh giá tái lập được**: bộ dữ liệu gán nhãn, chỉ số RAGAs, phiếu chấm người, kiểm thử tải.

> Luận văn đánh giá trên năm tài liệu của hệ thống OPEN EX Material Order System với bộ 194 câu hỏi silver.

## Câu hỏi nghiên cứu

| # | Câu hỏi |
|---|---|
| RQ1 | Truy hồi lai kết hợp xếp hạng lại có tìm đoạn liên quan chính xác hơn baseline chỉ dùng từ khoá không? |
| RQ2 | Sinh câu trả lời có căn cứ và trích dẫn nội tuyến có trung thực và gán nguồn đúng không? |
| RQ3 | Viết lại truy vấn và xếp hạng lại đóng góp gì? |

## Kết quả chính (tập test giữ riêng)

| Chỉ số | Kết quả | Ngưỡng | Trạng thái |
|---|---|---|---|
| Recall@5 / MRR (56 câu) | 0.866 / 0.789 | 0.85 / 0.75 | ✅ đạt |
| So với BM25 (0.848 / 0.677) | Recall@5 +1.8 điểm (p = 0.81, chưa có ý nghĩa thống kê); MRR +0.11 | — | cải thiện thứ hạng |
| So với RAG một tầng (0.734) | Recall@5 ≈ +13 điểm | — | — |
| Faithfulness (19 câu) | 0.957 | 0.90 | ✅ đạt |
| Answer relevancy (19 / 43 câu) | 0.820 / 0.781 | 0.85 | ⚠️ chưa đạt |
| Context precision (59 câu) | 0.794 (0.833 sau khi sửa truy hồi câu nối tiếp) | 0.80 | ✅ đạt sau khi sửa |
| Từ chối câu không có đáp án | 13 / 18 | — | — |
| Người chấm | 49 / 50 câu chấp nhận được trở lên | 85 % | ✅ (một người chấm) |
| P95 toàn trình (server CPU) | 44.3 s có rerank, ≈ 8.8 s không rerank | — | — |
| Tấn công prompt injection | 0 / 12 thành công | — | mẫu nhỏ |

Các hạn chế (chỉ tiêu được điều chỉnh sau khi đánh giá và có sự đồng ý của giảng viên hướng dẫn, chỉ một người chấm, kho tài liệu nhỏ, không có GPU) được nêu rõ trong chương *Hạn chế* của báo cáo luận văn.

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
| `eval/` | Bộ dữ liệu, script đánh giá, báo cáo kết quả, kho mini cho CI |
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
| [`docs/THESIS_VS_CODE.md`](docs/THESIS_VS_CODE.md) | Đối chiếu nội dung luận văn với mã nguồn |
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
