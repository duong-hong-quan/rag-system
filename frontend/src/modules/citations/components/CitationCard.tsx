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
import { useSourceFileActions } from "@/modules/citations/hooks/useSourceFileActions";

interface CitationCardProps {
  citation: NormalizedCitation;
  domId: string;
  selected: boolean;
  onSelect: (marker: number) => void;
  onOpenDetail: (citation: NormalizedCitation) => void;
  onViewPdf?: (citation: NormalizedCitation) => void;
  highlightTerms?: string[];
}

/** The single citation card used by the inspector; all labels come from the registry. */
export function CitationCard({
  citation: c,
  domId,
  selected,
  onSelect,
  onOpenDetail,
  onViewPdf,
  highlightTerms,
}: CitationCardProps) {
  const { t } = useTranslation();
  const { icon, label, sublabel } = describeCitation(c, t);
  const title = citationTitle(c) ?? t("citations.untitledDocument", "Untitled document");
  const isExcel = isExcelCitation(c);
  const { downloadOriginal } = useSourceFileActions();

  return (
    <div
      id={domId}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`[${c.marker_index}] ${title}`}
      onClick={() => onSelect(c.marker_index)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter") onOpenDetail(c);
        else if (e.key === " ") {
          e.preventDefault();
          onSelect(c.marker_index);
        }
      }}
      className={`bg-surface-container-lowest rounded-xl p-space-md shadow-xs border transition-all space-y-3 cursor-pointer scroll-mt-20 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        selected
          ? "border-tertiary ring-2 ring-tertiary/45 shadow-md bg-tertiary-fixed/15"
          : "border-outline-variant/30 hover:border-tertiary/50"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-2xs transition-colors ${
              selected ? "bg-tertiary-fixed text-on-tertiary-fixed" : "bg-surface-container-high text-primary"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">{icon}</span>
          </div>
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-1.5 py-0.2 rounded bg-tertiary-fixed text-on-tertiary-fixed border border-tertiary/40 font-mono text-[11px] font-bold shadow-2xs shrink-0">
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
          selected ? "border-tertiary bg-tertiary-fixed/20" : "border-tertiary/60 bg-surface-container-low"
        }`}
      >
        {c.snippet_table ? (
          <SnippetTable table={c.snippet_table} compact highlightTerms={highlightTerms} />
        ) : (
          <SnippetMarkdown snippet={c.snippet} size="compact" highlightTerms={highlightTerms} />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <CitationBadges citation={c} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isExcel && c.document.document_id && c.document.version_id && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void downloadOriginal(c);
              }}
              className="font-code-sm text-[11px] text-secondary bg-secondary-container/30 hover:bg-secondary-container/45 px-2 py-0.5 rounded border border-secondary/30 font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              title={t("citations.downloadOriginalExcel", "Tải về tệp Excel gốc (.xlsx)")}
            >
              <span className="material-symbols-outlined text-[13px]">file_download</span>
              <span>{t("citations.downloadExcelShort", "Tải Excel")}</span>
            </button>
          )}
          {(c.locator.kind === "page" || c.locator.kind === "sheet" || isExcel) && onViewPdf && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onViewPdf(c);
              }}
              className="font-code-sm text-[11px] text-on-tertiary-fixed bg-tertiary-fixed hover:opacity-90 px-2 py-0.5 rounded border border-tertiary/40 font-semibold flex items-center gap-1 transition-opacity cursor-pointer whitespace-nowrap"
              title={t("citations.viewLivePdf", "Bản xem trước trực quan")}
            >
              <span className="material-symbols-outlined text-[13px]">
                {isExcel ? "table_view" : "picture_as_pdf"}
              </span>
              <span>{t("citations.viewLiveShort", "Trực quan")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetail(c);
            }}
            className="font-code-sm text-[11px] text-primary hover:underline flex items-center gap-0.5 font-medium shrink-0 cursor-pointer whitespace-nowrap"
          >
            <span>{t("playground.view_chunk_detail", "Xem chi tiết")}</span>
            <span className="material-symbols-outlined text-[13px]">open_in_new</span>
          </button>
        </div>
      </div>
    </div>
  );
}
