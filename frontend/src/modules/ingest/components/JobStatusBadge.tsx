"use client";

import { useTranslation } from "react-i18next";
import type { IngestJobStage, IngestJobStatus } from "@/modules/shared/types/api";

const STAGE_KEY_MAP: Record<IngestJobStage, { key: string; fallback: string }> = {
  queued: { key: "documents.stage_queued", fallback: "Hàng đợi" },
  parsing: { key: "documents.stage_parsing", fallback: "Trích xuất" },
  storage: { key: "documents.stage_storage", fallback: "Lưu MinIO" },
  chunking: { key: "documents.stage_chunking", fallback: "Cắt đoạn" },
  embedding: { key: "documents.stage_embedding", fallback: "Tạo Vector" },
  indexing: { key: "documents.stage_indexing", fallback: "Lập chỉ mục" },
  completed: { key: "documents.stage_completed", fallback: "Hoàn tất" },
  failed: { key: "documents.stage_failed", fallback: "Thất bại" },
  cancelled: { key: "documents.stage_cancelled", fallback: "Đã hủy" },
};

export function JobStatusBadge({
  status,
  stage,
}: {
  status: IngestJobStatus;
  stage?: IngestJobStage;
}) {
  const { t } = useTranslation();

  if (status === "done") {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-secondary-container/30 text-secondary border border-secondary/30 font-code-sm text-[11px] font-semibold whitespace-nowrap">
        <span className="material-symbols-outlined text-[14px]">check_circle</span>
        <span>{t("documents.job_status_done", "Hoàn thành")}</span>
      </span>
    );
  }

  if (status === "cancelled") {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant border border-outline-variant/30 font-code-sm text-[11px] font-semibold whitespace-nowrap">
        <span className="material-symbols-outlined text-[14px]">cancel</span>
        <span>{t("documents.job_status_cancelled", "Đã hủy")}</span>
      </span>
    );
  }

  if (status === "running") {
    const stageDef = stage ? STAGE_KEY_MAP[stage] : null;
    const label = stageDef
      ? t(stageDef.key, stageDef.fallback)
      : t("documents.job_status_running", "Đang xử lý");
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/25 font-code-sm text-[11px] font-semibold whitespace-nowrap">
        <span className="material-symbols-outlined text-[14px] animate-spin">sync</span>
        <span>{label}</span>
      </span>
    );
  }

  if (status === "failed") {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-error-container/55 text-error border border-error/30 font-code-sm text-[11px] font-semibold whitespace-nowrap">
        <span className="material-symbols-outlined text-[14px]">error</span>
        <span>{t("documents.job_status_failed", "Thất bại")}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant border border-outline-variant/30 font-code-sm text-[11px] font-semibold whitespace-nowrap">
      <span className="material-symbols-outlined text-[14px]">schedule</span>
      <span>{t("documents.job_status_pending", "Đang chờ")}</span>
    </span>
  );
}
