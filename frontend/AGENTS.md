<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Frontend Agent Directives

## 🎨 THEME ALIGNMENT & DESIGN SYSTEM (Không tự suy nghĩ / chế giao diện tùy tiện)
1. **Tham chiếu trước khi code**: Tuyệt đối không tự suy nghĩ hoặc phát minh style riêng biệt. Mọi trang, card, bảng hoặc modal mới phải tham chiếu cấu trúc giao diện mẫu chuẩn trong dự án (chuẩn mực là `/members` và `/documents`).
2. **Material Design 3 Tokens Bắt Buộc**:
   - Khung trang: `w-full p-3 sm:p-4 lg:p-6` với layout Header Card thống nhất (`bg-surface-container-lowest border border-outline-variant/30 rounded-xl`).
   - Bảng màu: `bg-surface-container-lowest` (card chính), `bg-surface-container-low` (card phụ), `bg-surface-container-high` (ô input/hover), `border-outline-variant/30` (viền mờ tinh tế), `text-on-surface`, `text-on-surface-variant`.
   - Biểu tượng: Đồng nhất 100% Google Material Symbols (`material-symbols-outlined`), không dùng icon lung tung hoặc text thay icon.
   - Typography: `font-headline-sm`, `font-label-md`, `font-code-sm`.

## 🌐 100% i18n ENFORCEMENT (Luôn luôn xử lý i18n - Tuyệt đối không hardcode text)
1. **Zero Hardcoded Strings**: Nghiêm cấm hardcode bất kỳ văn bản giao diện nào (kể cả Tiếng Việt hay Tiếng Anh) trực tiếp vào file TSX/JSX (tiêu đề, label, nút bấm, placeholder, tooltip, modal alert, thông báo lỗi/thành công).
2. **Sử dụng Hook `useTranslation()`**:
   ```tsx
   const { t } = useTranslation();
   <button>{t("common.save", "Lưu")}</button>
   ```
3. **Đồng bộ song ngữ bắt buộc**: Khi thêm bất kỳ key dịch mới nào, **bắt buộc phải cập nhật đồng thời ở cả 2 tệp**:
   - `frontend/src/modules/shared/i18n/locales/vi.json` (Tiếng Việt)
   - `frontend/src/modules/shared/i18n/locales/en.json` (Tiếng Anh)
