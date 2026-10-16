"use client";

import { useTranslation } from "react-i18next";
import { isExcelCitation, type NormalizedCitation } from "@/modules/citations/normalizeCitation";

/** Score badge (hidden when the backend sent no score) + quality flag badges. */
export function CitationBadges({ citation }: { citation: NormalizedCitation }) {
  const { t } = useTranslation();
  const { score, flags } = citation;
  return (
    <>
      {isExcelCitation(citation) && (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300/60 dark:border-emerald-800 font-label-sm text-[10px] font-semibold whitespace-nowrap"
          title={t(
            "citations.excelConvertedPdfHint",
            "Bảng tính Excel đã được chuẩn hóa sang PDF để phục vụ trích dẫn trực quan",
          )}
        >
          <span className="material-symbols-outlined text-[13px]">transform</span>
          <span>{t("citations.excelConvertedPdfBadge", "Excel ➔ PDF")}</span>
        </span>
      )}
      {score != null && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-label-sm text-[10px] font-semibold whitespace-nowrap">
          <span className="material-symbols-outlined text-[13px]">verified</span>
          {t("citations.score", { score: Math.round(score * 100), defaultValue: "Relevance {{score}}%" })}
        </span>
      )}
      {flags.includes("deprecated") && (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-error-container text-on-error-container font-label-sm text-[10px] font-semibold whitespace-nowrap"
          title={t("citations.flagDeprecatedHint", "This source has been marked as deprecated / no longer valid")}
        >
          <span className="material-symbols-outlined text-[13px]">block</span>
          {t("citations.flagDeprecated", "Deprecated")}
        </span>
      )}
      {flags.includes("low_confidence") && (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container font-label-sm text-[10px] font-semibold whitespace-nowrap"
          title={t("citations.flagLowConfidenceHint", "The source location was detected with low confidence")}
        >
          <span className="material-symbols-outlined text-[13px]">warning</span>
          {t("citations.flagLowConfidence", "Low confidence")}
        </span>
      )}
    </>
  );
}

/** Data-only location trail rendered as chips. */
export function CitationBreadcrumb({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {items.map((item, i) => (
        <span key={`${i}-${item}`} className="inline-flex items-center gap-1 min-w-0">
          {i > 0 && <span className="material-symbols-outlined text-[12px] text-outline">chevron_right</span>}
          <span className="px-1.5 py-0.5 rounded-md bg-surface-container-high text-on-surface-variant font-code-sm text-[10px] truncate max-w-[12rem]">
            {item}
          </span>
        </span>
      ))}
    </div>
  );
}
