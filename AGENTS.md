# Antigravity Agent Directives & Repository Rules

## 🚨 MANDATORY RULE: PRE-PUSH QUALITY VERIFICATION

> **CRITICAL DIRECTIVE**: Under NO circumstances may the AI agent execute `git push` without first running and passing 100% of the project's quality checks. A "blind push" or pushing code with unverified linters/tests is strictly forbidden.

### 1. Verification Protocol Before Every Git Push

Before any `git push origin <branch>`:
The agent **MUST** run the verification suite and confirm that **ALL** checks exit with status code `0`.

You can run the unified check script from the repository root:
```bash
./scripts/verify-all.sh
```

Or execute the checks for the modified domains:

#### A. Backend Checks (if any file in `backend/` was modified)
1. **Ruff Linter & Import Sorter**:
   ```bash
   cd backend && ./.venv/bin/ruff check src tests
   ```
   *Requirement*: `All checks passed!` (0 errors). Never leave un-sorted or un-formatted imports (Ruff `I001`).
2. **Mypy Static Type Checker**:
   ```bash
   cd backend && ./.venv/bin/mypy src
   ```
   *Requirement*: `Success: no issues found` (0 errors).
3. **Alembic Migrations Dry-Run**:
   ```bash
   cd backend && ./.venv/bin/alembic upgrade head --sql
   ```
   *Requirement*: Status code `0` (clean static SQL generation without parameter or syntax errors).
4. **Pytest Unit Test Suite**:
   ```bash
   cd backend && ./.venv/bin/pytest tests/unit/
   ```
   *Requirement*: 100% tests passed.

#### B. Frontend Checks (if any file in `frontend/` was modified)
1. **ESLint**:
   ```bash
   cd frontend && npm run lint
   ```
   *Requirement*: `0 errors` (No syntax, hook, or formatting errors).
2. **TypeScript Typecheck**:
   ```bash
   cd frontend && npm run typecheck
   ```
   *Requirement*: Exit code `0` (0 type errors).
3. **Next.js Production Build**:
   ```bash
   cd frontend && npm run build
   ```
   *Requirement*: All routes prerender and compile successfully without build errors.

---

### 2. Failure Recovery Protocol

If ANY check fails:
1. **STOP**: Do NOT execute `git commit` or `git push`.
2. **ANALYZE & FIX**: Inspect the failure output, identify the root cause, and apply the necessary fixes.
3. **RE-VERIFY**: Re-run the failed check and the full suite until all steps report success.
4. **PROCEED**: Only once all tests and linters pass cleanly, proceed to stage, commit, and push.

---

### 3. General Codebase Guidelines
- **Comments & Prompts**: 100% English for code comments, docstrings, and LLM system prompts.
- **Tenant Isolation**: All database queries and RAG operations must enforce `project_id`.

---

## 🎨 MANDATORY FRONTEND RULES: THEME ALIGNMENT & 100% i18n ENFORCEMENT

### 1. Strict Theme Alignment (Không tự suy nghĩ / chế giao diện tùy tiện)
- **Check Existing Layouts First**: Trước khi tạo mới hoặc sửa bất kỳ trang, component, modal hay form nào, Agent **BẮT BUỘC** phải tham chiếu giao diện mẫu chuẩn đã có trong dự án (chuẩn mực là `/members` và `/documents`).
- **Nghiêm cấm tự phát minh giao diện**: Tuyệt đối không tự sáng tạo phong cách, không dùng mã màu hex tùy tiện, không pha tạp style không có trong Design System.
- **Tuân thủ 100% Material Design 3 Design Tokens**:
  - **Nền (Backgrounds)**: `bg-surface-container-lowest` (thẻ chính), `bg-surface-container-low` (tiểu mục/subcard), `bg-surface-container-high` (ô input/hover), `bg-surface-container-highest`.
  - **Đường viền (Borders)**: `border border-outline-variant/30` (hoặc `/20` cho thành phần phụ).
  - **Bo góc (Border Radius)**: `rounded-xl` (12px) cho card, `rounded-lg` (8px) cho button/input, `rounded-2xl` cho khung master.
  - **Khoảng cách (Spacing)**: Khung trang chuẩn `w-full p-3 sm:p-4 lg:p-6`, khoảng cách thẻ `p-space-md sm:p-space-lg`.
  - **Kiểu chữ (Typography)**: `font-headline-sm`, `font-label-md`, `font-code-sm`.
  - **Biểu tượng (Icons)**: Đồng nhất 100% bằng Google Material Symbols (`material-symbols-outlined`). Tuyệt đối không dùng icon thư viện khác lung tung hoặc text trần.
  - **Màu chữ & Nhấn**: `text-on-surface`, `text-on-surface-variant`, `text-primary`, `bg-primary text-on-primary`, `bg-primary/10 text-primary`.

### 2. Mandatory Internationalization (Luôn luôn xử lý i18n - Tuyệt đối không hardcode text)
- **Zero Hardcoded Strings**: Nghiêm cấm hardcode bất kỳ văn bản giao diện nào (kể cả Tiếng Việt hay Tiếng Anh) trực tiếp vào file TSX/JSX (tiêu đề, label, nút bấm, placeholder, tooltip, modal alert, thông báo lỗi/thành công).
- **Sử dụng Hook `useTranslation()`**:
  ```tsx
  const { t } = useTranslation();
  // Luôn gọi qua t()
  <button>{t("common.save", "Lưu")}</button>
  ```
- **Đồng bộ song ngữ (Dual-locale)**: Bất kỳ key dịch mới nào được thêm vào **BẮT BUỘC PHẢI KHAI BÁO CẢ 2 NƠI**:
  1. `frontend/src/modules/shared/i18n/locales/vi.json` (Tiếng Việt)
  2. `frontend/src/modules/shared/i18n/locales/en.json` (Tiếng Anh)
- **Cấu trúc Key i18n có thứ tự**: Đặt key theo domain/module (ví dụ `documents.*`, `openproject.*`, `members.*`, `common.*`).
