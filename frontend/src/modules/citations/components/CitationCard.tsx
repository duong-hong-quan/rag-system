"use client";

import { useTranslation } from "react-i18next";
import {
  citationTitle,
  isExcelCitation,
  type NormalizedCitation,
} from "@/modules/citations/normalizeCitation";
import { describeCitation } from "@/modules/citations/registry";
import { CitationBadges, CitationBreadcrumb } from "@/modules/citations/components/CitationBadges";
import { SnippetMarkdown } from "@/modules/citations/components/SnippetMarkdown";
import { SnippetTable } from "@/modules/citations/components/SnippetTable";
import { getVersionUrl } from "@/modules/projects/api/documentApi";

interface CitationCardProps {
  citation: NormalizedCitation;
  domId: string;
  selected: boolean;
  onSelect: (marker: number) => void;
  onOpenDetail: (citation: NormalizedCitation) => void;
  onViewPdf?: (citation: NormalizedCitation) => void;
}

/** The single citation card used by the inspector; all labels come from the registry. */
export function CitationCard({ citation: c, domId, selected, onSelect, onOpenDetail, onViewPdf }: CitationCardProps) {
  const { t } = useTranslation();
  const { icon, label, sublabel } = describeCitation(c, t);
  const title = citationTitle(c) ?? t("citations.untitledDocument", "Untitled document");
  const isExcel = isExcelCitation(c);

  return (
    <div
      id={domId}
      onClick={() => onSelect(c.marker_index)}
      className={`bg-surface-container-lowest rounded-xl p-space-md shadow-xs border transition-all space-y-3 cursor-pointer scroll-mt-20 ${
        selected
          ? "border-amber-400 ring-2 ring-amber-300/90 shadow-md bg-amber-50/40 dark:bg-amber-950/20"
          : "border-outline-variant/30 hover:border-amber-300/80"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-2xs transition-colors ${
              selected ? "bg-amber-300 text-amber-950" : "bg-surface-container-high text-primary"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">{icon}</span>
          </div>
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-1.5 py-0.2 rounded bg-amber-300 text-amber-950 border border-amber-400 font-mono text-[11px] font-bold shadow-2xs shrink-0">
                [{c.marker_index}]
              </span>
              <span className="font-label-md text-xs font-bold text-on-surface truncate" title={title}>
                {title}
              </span>
            </div>
            <span className="font-body-sm text-[11px] text-on-surface-variant mt-0.5 truncate" title={label}>
              {label}
              {sublabel ? ` · ${sublabel}` : ""}
            </span>
          </div>
        </div>
        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-label-sm text-[10px] font-semibold shrink-0 whitespace-nowrap">
          {c.access_tag || t("playground.valid_doc", "Hợp lệ")}
        </span>
      </div>

      <CitationBreadcrumb items={c.breadcrumb} />

      <div
        className={`p-3 rounded-lg border-l-4 overflow-hidden transition-colors ${
          selected ? "border-amber-400 bg-amber-100/30 dark:bg-amber-950/30" : "border-amber-300/80 bg-surface-container-low"
        }`}
      >
        {c.snippet_table ? (
          <SnippetTable table={c.snippet_table} compact />
        ) : (
          <SnippetMarkdown snippet={c.snippet} size="compact" />
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <CitationBadges citation={c} />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isExcel && c.document.document_id && c.document.version_id && (
            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                try {
                  const { url } = await getVersionUrl(
                    c.document.document_id!,
                    c.document.version_id!,
                    "attachment",
                    "original",
                  );
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = c.document.file_name || "document.xlsx";
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                } catch {
                  // Fallback
                }
              }}
              className="font-code-sm text-[11px] text-emerald-800 dark:text-emerald-300 bg-emerald-100/80 hover:bg-emerald-200 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 px-2 py-0.5 rounded border border-emerald-300/60 font-semibold flex items-center gap-1 transition-colors cursor-pointer"
              title={t("citations.downloadOriginalExcel", "Tải về tệp Excel gốc (.xlsx)")}
            >
              <span className="material-symbols-outlined text-[13px]">file_download</span>
              <span>{t("citations.downloadExcelShort", "Tải Excel")}</span>
            </button>
          )}
          {(c.locator.kind === "page" || isExcel) && onViewPdf && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onViewPdf(c);
              }}
              className="font-code-sm text-[11px] text-amber-900 dark:text-amber-200 bg-amber-300/80 hover:bg-amber-300 dark:bg-amber-600/30 dark:hover:bg-amber-600/50 px-2 py-0.5 rounded border border-amber-400 font-semibold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[13px]">picture_as_pdf</span>
              <span>{t("citations.viewLivePdf", "Bản xem trước trực quan (PDF)")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetail(c);
            }}
            className="font-code-sm text-[11px] text-primary hover:underline flex items-center gap-0.5 font-medium shrink-0 cursor-pointer"
          >
            <span>{t("playground.view_chunk_detail", "Xem chi tiết")}</span>
            <span className="material-symbols-outlined text-[13px]">open_in_new</span>
          </button>
        </div>
      </div>
    </div>
  );
}
