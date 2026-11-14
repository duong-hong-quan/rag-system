"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { useCan } from "@/modules/shared/auth/PermissionContext";
import type { PermissionAction } from "@/modules/shared/auth/permissions";

export interface PageAccessGuardProps {
  requiredActions?: PermissionAction | PermissionAction[];
  match?: "all" | "any";
  requireAdmin?: boolean;
  children: ReactNode;
}

const ADMIN_PERMISSION_ACTIONS: PermissionAction[] = [
  "system:user_manage",
  "system:user_approve",
  "system:audit_read",
  "system:policy_manage",
  "system:settings_edit",
];

export function PageAccessGuard({
  requiredActions,
  match = "any",
  requireAdmin = false,
  children,
}: PageAccessGuardProps) {
  const { t } = useTranslation();
  const { can, isGlobalAdmin, loading, role } = useCan();

  if (loading) {
    return (
      <div className="w-full p-3 sm:p-4 lg:p-6 flex items-center justify-center min-h-[60vh]">
        <div className="flex flex-col items-center gap-3 p-6 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-xs">
          <span className="material-symbols-outlined text-primary text-[28px] animate-spin">
            progress_activity
          </span>
          <span className="font-label-md text-xs text-on-surface-variant">
            {t("common.loading", "Đang tải...")}
          </span>
        </div>
      </div>
    );
  }

  const permitted = requireAdmin
    ? isGlobalAdmin || can(ADMIN_PERMISSION_ACTIONS, "any")
    : requiredActions
    ? isGlobalAdmin || can(requiredActions, match)
    : true;

  if (permitted) {
    return <>{children}</>;
  }

  return (
    <div className="w-full p-3 sm:p-4 lg:p-6 flex items-center justify-center min-h-[70vh]">
      <div
        data-testid="page-access-denied"
        className="max-w-lg w-full bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-space-md sm:p-space-lg shadow-xs text-center flex flex-col items-center gap-4"
      >
        <div className="w-14 h-14 rounded-2xl bg-error-container/50 text-error flex items-center justify-center">
          <span className="material-symbols-outlined text-[30px]">gpp_maybe</span>
        </div>

        <div className="space-y-1.5">
          <h1 className="font-headline-sm text-lg font-bold text-on-surface">
            {t("rbac.access_denied_title", "Không đủ quyền truy cập phân hệ này")}
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
            {t(
              "rbac.access_denied_desc",
              "Vai trò hiện tại của bạn trong dự án không có quyền mở trang này. Vui lòng liên hệ Quản trị viên dự án nếu bạn cần cấp thêm quyền."
            )}
          </p>
        </div>

        {role && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-surface-container-low border border-outline-variant/30 font-code-sm text-xs text-on-surface-variant">
            <span className="material-symbols-outlined text-[15px] text-primary">verified_user</span>
            <span>
              {t("rbac.current_role_label", {
                role,
                defaultValue: `Vai trò hiện tại: ${role}`,
              })}
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <Link
            href="/chat"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">smart_toy</span>
            <span>{t("rbac.go_to_chat", "Mở Trợ lý Chat RAG")}</span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface text-xs font-semibold border border-outline-variant/30 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">home</span>
            <span>{t("common.home", "Trang chủ")}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
