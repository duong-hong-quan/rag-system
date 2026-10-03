"use client";

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { NormalizedCitation } from "@/modules/citations/normalizeCitation";
import { CitationCard } from "@/modules/citations/components/CitationCard";

interface CitationPanelProps {
  /** Assistant message whose citations are displayed. */
  messageId: string | null;
  citations: NormalizedCitation[];
  /** Selected marker within `messageId`, if any. */
  activeMarker: number | null;
  onSelect: (marker: number) => void;
  onOpenDetail: (citation: NormalizedCitation) => void;
  isCandidateSources?: boolean;
}

export function citationCardDomId(messageId: string | null, marker: number): string {
  return `citation-card-${messageId ?? "none"}-${marker}`;
}

/** Retrieval inspector: header, citation list of ONE message, footer. */
export function CitationPanel({
  messageId,
  citations,
  activeMarker,
  onSelect,
  onOpenDetail,
  isCandidateSources = false,
}: CitationPanelProps) {
  const { t } = useTranslation();

  // Bring the selected card into view whenever the selection changes.
  useEffect(() => {
    if (activeMarker == null) return;
    const el = document.getElementById(citationCardDomId(messageId, activeMarker));
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [messageId, activeMarker]);

  return (
    <>
      <div className="px-space-md py-3 bg-surface-container-low border-b border-surface-container-high shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 shadow-xs">
              <span className="material-symbols-outlined text-[18px]">
                {isCandidateSources ? "hourglass_top" : "library_books"}
              </span>
            </div>
            <div className="min-w-0">
              <h2 className="font-headline-sm text-sm font-bold text-on-surface truncate">
                {isCandidateSources
                  ? t("playground.candidate_sources_title", "Nguồn tài liệu ứng viên")
                  : t("playground.inspector_title", "Nguồn tài liệu trích xuất")}
              </h2>
              <p className="font-body-sm text-[11px] text-on-surface-variant truncate">
                {isCandidateSources
                  ? t("playground.candidate_sources_subtitle", "Đang đối chiếu tài liệu ứng viên...")
                  : citations.length > 0
                    ? t("playground.inspector_subtitle", { count: citations.length })
                    : t("playground.citations_empty_title", "Chưa có trích dẫn nào")}
              </p>
            </div>
          </div>
          {isCandidateSources ? (
            <div className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-label-sm text-[11px] font-semibold flex items-center gap-1 shrink-0 animate-pulse">
              <span className="material-symbols-outlined text-[15px]">sync</span>
              <span>{t("playground.candidate_sources_badge", "Đang stream")}</span>
            </div>
          ) : (
            <div className="px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20 font-label-sm text-[11px] font-semibold flex items-center gap-1 shrink-0">
              <span className="material-symbols-outlined text-[15px]">verified</span>
              <span>{t("playground.verified_badge", "Đã đối chiếu")}</span>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-space-md space-y-3.5 bg-surface">
        {citations.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-2 text-on-surface-variant">
            <span className="material-symbols-outlined text-3xl text-outline">fact_check</span>
            <p className="text-xs font-semibold text-on-surface">
              {t("playground.citations_empty_title", "Chưa có trích dẫn nào")}
            </p>
            <p className="text-[11px] leading-relaxed max-w-xs">
              {t(
                "playground.citations_empty_desc",
                "Khi trợ lý AI đối soát các đoạn văn bản trong cơ sở tri thức để giải đáp câu hỏi, các đoạn trích nguồn sẽ tự động xuất hiện tại đây kèm điểm số phù hợp.",
              )}
            </p>
          </div>
        ) : (
          citations.map((c) => (
            <CitationCard
              key={`${c.passage_id}-${c.marker_index}`}
              citation={c}
              domId={citationCardDomId(messageId, c.marker_index)}
              selected={activeMarker === c.marker_index}
              onSelect={onSelect}
              onOpenDetail={onOpenDetail}
            />
          ))
        )}
      </div>

      <div className="p-3 bg-surface-container-low border-t border-surface-container-high/60 flex items-center justify-between font-code-sm text-[11px] text-on-surface-variant">
        <span className="flex items-center gap-1.5">
          <span className="material-symbols-outlined text-primary text-[15px]">
            {isCandidateSources ? "sync" : "verified"}
          </span>
          <span>
            {isCandidateSources
              ? t("playground.candidate_source_status", "Đang đối chiếu nguồn ứng viên...")
              : t("playground.citation_source_status", "Nguồn trích dẫn xác thực")}
          </span>
        </span>
        <span className="text-primary font-semibold font-mono">
          {citations.length} {t("playground.sources_count", "nguồn")}
        </span>
      </div>
    </>
  );
}
