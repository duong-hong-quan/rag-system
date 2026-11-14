"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { t } = useTranslation();

  useEffect(() => {
    console.error("Application boundary error:", error);
  }, [error]);

  return (
    <div className="min-h-screen w-full bg-surface-container p-4 flex items-center justify-center">
      <div className="max-w-lg w-full bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-space-md sm:p-space-lg shadow-xs text-center flex flex-col items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-error-container/50 text-error flex items-center justify-center">
          <span className="material-symbols-outlined text-[30px]">error</span>
        </div>
        <h1 className="font-headline-sm text-lg font-bold text-on-surface">
          {t("errors.boundary_title", "Đã xảy ra sự cố hiển thị")}
        </h1>
        <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed">
          {t(
            "errors.boundary_desc",
            "Phân hệ giao diện gặp lỗi không mong muốn. Bạn có thể thử tải lại phân hệ hoặc quay về trang chủ."
          )}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">refresh</span>
            <span>{t("common.retry", "Thử lại")}</span>
          </button>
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
