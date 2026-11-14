"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";

export default function NotFoundPage() {
  const { t } = useTranslation();

  return (
    <AppShell>
      <div className="w-full p-3 sm:p-4 lg:p-6 flex items-center justify-center min-h-[70vh]">
        <div className="max-w-lg w-full bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-space-md sm:p-space-lg shadow-xs text-center flex flex-col items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[30px]">explore_off</span>
          </div>
          <span className="font-code-sm text-xs font-bold uppercase tracking-wider text-primary">
            404
          </span>
          <h1 className="font-headline-sm text-lg font-bold text-on-surface">
            {t("errors.not_found_title", "Không tìm thấy trang yêu cầu")}
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
            {t(
              "errors.not_found_desc",
              "Đường dẫn bạn truy cập không tồn tại hoặc đã được di chuyển sang phân hệ khác."
            )}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">home</span>
              <span>{t("common.home", "Trang chủ")}</span>
            </Link>
            <Link
              href="/chat"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface text-xs font-semibold border border-outline-variant/30 transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">smart_toy</span>
              <span>{t("nav.playground", "Trợ lý Chat RAG")}</span>
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
