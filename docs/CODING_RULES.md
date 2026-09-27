# RAG System Codebase Rules & Architecture Standards

Hướng dẫn và quy định mã nguồn đồng nhất cho toàn bộ dự án RAG System (Frontend & Backend). Tất cả các module mới hoặc refactor phải tuân thủ nghiêm ngặt các quy tắc dưới đây.

---

## 1. Code Comments & LLM Prompting Standards (Nghiêm cấm Tiếng Việt trong Code Comments & Prompts)

- **Code Comments & Docstrings**: Toàn bộ chú thích mã nguồn (inline comments), mô tả hàm/lớp (docstrings), và ghi chú kỹ thuật ở cả Frontend và Backend **BẮT BUỘC sử dụng 100% Tiếng Anh**. Nghiêm cấm viết comment bằng Tiếng Việt trong codebase.
- **LLM Prompts & Templates**: Tất cả system prompts, prompt templates, câu điều hướng cho LLM, và logic rewrite prompt **BẮT BUỘC sử dụng 100% Tiếng Anh**. Văn bản hiển thị trên giao diện người dùng phải được phân tách qua hệ thống i18n (`vi.json` / `en.json`), không hardcode Tiếng Việt trong backend prompts.

---

## 2. Frontend Architecture Standard (Next.js + Ant Design + Redux + i18n)

### 2.1 UI Component Library & Theme
- **Thư viện UI**: Sử dụng 100% **Ant Design (`antd`)** và `@ant-design/icons`. Không viết tự do các nút bấm hoặc ô nhập liệu HTML thuần nếu Antd đã có sẵn component tương ứng.
- **Color Palette**: Tông màu chủ đạo **Ant Blue (`#1677ff`)**. Mọi màu sắc chủ đạo phải sử dụng token từ `theme.useToken()` hoặc Antd CSS variables.
- **Responsive & Layout**: Sử dụng Antd `Layout` (`Header`, `Sider`, `Content`, `Footer`), `Grid` (`Row`, `Col`), `Space`, và `Flex`.

### 2.2 State Management Rules (Redux Toolkit)
- Tất cả State toàn cục (danh sách dự án, dự án đang chọn, danh sách hội thoại, cài đặt giao diện, ngôn ngữ) **phải lưu trữ trong Redux Store** (`frontend/src/modules/shared/store/`).
- **Slices**: Phân chia theo domain (`projectSlice.ts`, `conversationSlice.ts`, `uiSlice.ts`).
- **Selectors**: Luôn định nghĩa memoized selectors trong slice để UI component subscribe dữ liệu hiệu quả.
- **Không truyền State qua quá 2 cấp Component (Prop Drilling)** -> Sử dụng Redux Hooks (`useAppSelector`, `useAppDispatch`).

### 2.3 Data Fetching & Hook Pattern Rules
- **Tách biệt hoàn toàn Data Fetching khỏi UI Component**: UI component **KHÔNG ĐƯỢC** gọi API trực tiếp.
- Tất cả các tác vụ API phải được đóng gói thông qua **Custom Hooks** trong từng module:
  - `useProjects()`: Quản lý fetching, tạo mới, chuyển đổi project.
  - `useConversations()`: Quản lý lấy danh sách hội thoại theo project, tạo mới, xóa hội thoại.
  - `useChatQuery()`: Quản lý gửi câu hỏi RAG, streaming, xử lý lỗi.
- Custom Hooks chịu trách nhiệm dispatch Redux actions và trả về các helper methods cùng `loading`, `error` state.

### 2.4 Internationalization (i18n) Rules
- Mọi chuỗi văn bản giao diện (labels, placeholders, tooltips, thông báo lỗi, thông báo thành công) **KHÔNG ĐƯỢC hardcode**.
- Phải sử dụng hook `useTranslation()` từ `react-i18next`:
  ```tsx
  const { t } = useTranslation();
  <Button>{t("common.create")}</Button>
  ```
- File từ điển ngôn ngữ được lưu tại `frontend/src/modules/shared/i18n/locales/vi.json` và `en.json`.

---

## 3. Backend & Data Isolation Standards

### 3.1 Project Tenant Isolation (Cô lập dữ liệu tuyệt đối)
- Mọi thực thể dữ liệu (`Document`, `DocumentVersion`, `Conversation`) **bắt buộc phải gắn liền với `project_id`**.
- Mọi câu truy vấn RAG (`/query`) hoặc danh sách lịch sử (`/conversations`) **bắt buộc phải nhận `project_id`**.
- `AccessFilter` trên backend phải áp dụng mệnh đề điều kiện kép:
  1. `project_id = :active_project_id`
  2. `access_tag IN (:allowed_tags)`
- **Quy tắc An toàn**: Tuyệt đối không bao giờ cho phép truy vấn không có `project_id` trong môi trường Live để tránh rò rỉ dữ liệu chéo giữa các dự án.

### 3.2 Modular Monolith Structure (`ragapp/modules/`)
- Mọi domain mới phải được đóng gói thành một module riêng biệt bên trong `ragapp/modules/<domain_name>/`.
- Mỗi module tự chứa `models.py`, `schemas.py`, `repository.py`, và `router.py`.

---

## 4. Directory Structure Guidelines

```
rag-system/
├── backend/
│   ├── src/ragapp/
│   │   ├── core/                # Central Configuration, DB Session, Security, Logging
│   │   └── modules/             # Domain Modules
│   │       ├── identity_project/# Project & Tenant Isolation
│   │       ├── conversations/   # Chat History & Thread Management
│   │       ├── ingestion/       # Parsing (PDF, DOCX, XLSX), Chunking, Ingest Jobs
│   │       ├── retrieval/       # Multi-retriever (BM25 + pgvector) & AccessFilter
│   │       ├── generation/      # LLM Providers (Gemini, OpenAI, Stub)
│   │       └── query_pipeline/  # RAG Pipeline, Guardrails, Citation Mapper
├── frontend/
│   ├── src/
│   │   ├── app/                 # Next.js App Router Page Entrypoints
│   │   └── modules/             # Modular Feature Domains
│   │       ├── projects/        # Project Selection & Creation
│   │       ├── conversations/   # Conversation History
│   │       ├── chat/            # RAG Answer Panel, Actions & Citation Drawer
│   │       ├── ingest/          # Upload Form & Ingestion Job Progress
│   │       └── shared/          # TopBar, Redux Store, Theme, i18n, API Types
└── docs/
    └── CODING_RULES.md          # Quy tắc và chuẩn hóa mã nguồn này
```

---

## 5. Pre-Push Quality Verification Standards (Bắt buộc Pass 100% trước khi Push)

Nghiêm cấm tuyệt đối hành vi commit hoặc push code trực tiếp lên git khi chưa chạy kiểm tra hoặc đang có lỗi kiểm tra linter/typecheck/test/build.

### 5.1 Quy trình kiểm tra bắt buộc (Tự động hoặc Thủ công)
Trước khi thực hiện `git push`:
1. Chạy script kiểm tra hợp nhất toàn diện:
   ```bash
   ./scripts/verify-all.sh
   ```
2. Hoặc kiểm tra chi tiết theo phân vùng thay đổi:
   - **Backend**:
     - `ruff check src tests`: Bắt buộc 0 lỗi (không để sót lỗi sort import `I001`).
     - `mypy src`: Bắt buộc 0 lỗi.
     - `pytest tests/unit/`: Bắt buộc 100% tests pass.
   - **Frontend**:
     - `npm run lint`: Bắt buộc 0 lỗi.
     - `npm run typecheck`: Bắt buộc 0 lỗi.
     - `npm run build`: Bắt buộc biên dịch thành công toàn bộ các routes.

### 5.2 Xử lý khi có lỗi
- Nếu bất kỳ bước nào thất bại (exit code != 0), **DỪNG LẠI NGAY LẬP TỨC**.
- Tìm nguyên nhân, khắc phục triệt để và chạy lại quy trình kiểm tra cho đến khi toàn bộ các kiểm tra đều đạt màu xanh (pass) mới được phép tạo commit và push.
