import { useTranslation } from "react-i18next";
import type { Citation } from "@/modules/shared/types/api";

interface CitationCardProps {
  citation: Citation;
  active: boolean;
  onClick: () => void;
}

export function CitationCard({ citation, active, onClick }: CitationCardProps) {
  const { t } = useTranslation();
  const isInternal = citation.access_tag === "internal";
  const isConfidential = citation.access_tag === "confidential";

  const docDisplayName =
    citation.document_title ||
    citation.file_name ||
    (citation.document_id.length > 20
      ? `${citation.document_id.slice(0, 10)}...${citation.document_id.slice(-6)}`
      : citation.document_id);

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      className={`group cursor-pointer rounded-xl border p-3.5 transition-all space-y-2.5 ${
        active
          ? "border-accent bg-accent/5 ring-2 ring-accent/20 shadow-xs"
          : "border-black/10 dark:border-white/10 bg-surface hover:border-accent/40 hover:bg-black/5 dark:hover:bg-white/5"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] font-bold transition-all shrink-0 ${
              active ? "bg-accent text-white" : "bg-accent/10 text-accent group-hover:bg-accent group-hover:text-white"
            }`}
          >
            {citation.marker_index}
          </span>
          <div className="flex flex-col min-w-0">
            <span
              className="text-xs font-semibold text-fg-primary truncate max-w-[170px]"
              title={citation.document_title || citation.file_name || citation.document_id}
            >
              {docDisplayName}
            </span>
            {citation.sheet_name ? (
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium truncate max-w-[170px]">
                {t("playground.sheet_label", { sheet: citation.sheet_name, defaultValue: `Sheet: ${citation.sheet_name}` })}
              </span>
            ) : /\.(xlsx?|csv|tsv)$/i.test(citation.file_name || citation.document_title || "") ? (
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium truncate max-w-[170px]">
                {t("playground.excel_sheet", "Excel Sheet")}
              </span>
            ) : citation.page_number ? (
              <span className="text-[10px] text-blue-600 dark:text-blue-400 font-medium">
                {t("playground.page_label", { page: citation.page_number, defaultValue: `Trang ${citation.page_number}` })}
              </span>
            ) : null}
          </div>
        </div>


        <span
          className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
            isConfidential
              ? "bg-red-500/10 text-red-600"
              : isInternal
              ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
              : "bg-emerald-500/10 text-emerald-600"
          }`}
        >
          {citation.access_tag}
        </span>
      </div>

      <p className="text-xs text-fg-secondary leading-relaxed line-clamp-4 bg-canvas/50 p-2 rounded-lg border border-black/5 dark:border-white/5 italic">
        &ldquo;{citation.snippet}&rdquo;
      </p>
    </div>
  );
}
