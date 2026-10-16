"use client";

import { useEffect, useState } from "react";
import { message } from "antd";
import { useTranslation } from "react-i18next";
import type { NormalizedCitation } from "@/modules/citations/normalizeCitation";
import { citationTitle, isExcelCitation } from "@/modules/citations/normalizeCitation";
import { CitationCard } from "@/modules/citations/components/CitationCard";
import { PdfPreview } from "@/modules/citations/components/PdfPreview";
import { SnippetMarkdown } from "@/modules/citations/components/SnippetMarkdown";
import { getVersionUrl } from "@/modules/projects/api/documentApi";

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

/** Retrieval inspector: header, dual-mode (visual PDF preview or sources list), footer. */
export function CitationPanel({
  messageId,
  citations,
  activeMarker,
  onSelect,
  onOpenDetail,
  isCandidateSources = false,
}: CitationPanelProps) {
  const { t } = useTranslation();

  const canPreviewAsPdf = (c: NormalizedCitation | null | undefined): boolean =>
    Boolean(
      c &&
        c.document.document_id &&
        c.document.version_id &&
        (c.locator.kind === "page" || isExcelCitation(c)),
    );

  const hasAnyPdf = citations.some(canPreviewAsPdf);

  // Default to visual PDF preview if PDF/page citations exist, otherwise list
  const [viewMode, setViewMode] = useState<"visual" | "list">(hasAnyPdf ? "visual" : "list");
  const [prevMessageId, setPrevMessageId] = useState(messageId);
  const [prevActiveMarker, setPrevActiveMarker] = useState(activeMarker);
  const [showExcerptDrawer, setShowExcerptDrawer] = useState(false);
  const [openingOriginal, setOpeningOriginal] = useState(false);

  // If active message changes, re-initialize viewMode based on PDF presence
  if (messageId !== prevMessageId) {
    setPrevMessageId(messageId);
    if (hasAnyPdf && viewMode !== "visual") {
      setViewMode("visual");
    }
  }

  // If activeMarker changes (e.g. user clicked [1] or [2] deep-link in chat), ensure visual mode is active
  if (activeMarker !== prevActiveMarker) {
    setPrevActiveMarker(activeMarker);
    if (activeMarker != null && hasAnyPdf && viewMode !== "visual") {
      setViewMode("visual");
    }
  }

  // Bring the selected card into view whenever the selection changes in list mode
  useEffect(() => {
    if (activeMarker == null || viewMode !== "list") return;
    const el = document.getElementById(citationCardDomId(messageId, activeMarker));
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [messageId, activeMarker, viewMode]);

  // Find active citation or default to first
  const activeCitation =
    (activeMarker != null ? citations.find((c) => c.marker_index === activeMarker) : null) ??
    citations[0];

  const activeHasPdf = canPreviewAsPdf(activeCitation);
  const activeIsExcel = isExcelCitation(activeCitation);

  const handleOpenOriginal = async (c: NormalizedCitation) => {
    if (!c.document.document_id || !c.document.version_id) return;
    setOpeningOriginal(true);
    try {
      const { url } = await getVersionUrl(
        c.document.document_id,
        c.document.version_id,
        "inline",
        "pdf",
      );
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      message.error(t("citations.openOriginalFailed", "Không thể mở tài liệu gốc"));
    } finally {
      setOpeningOriginal(false);
    }
  };

  const handleDownloadOriginal = async (c: NormalizedCitation) => {
    if (!c.document.document_id || !c.document.version_id) return;
    try {
      const { url } = await getVersionUrl(
        c.document.document_id,
        c.document.version_id,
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
      message.error(t("citations.downloadFailed", "Không thể tải xuống tệp"));
    }
  };

  const copyExcerpt = (text: string) => {
    navigator.clipboard.writeText(text);
    message.success(t("common.copied", "Đã sao chép!"));
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-surface">
      {/* Panel Top Header */}
      <div className="px-space-md py-2.5 bg-surface-container-low border-b border-surface-container-high shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 shadow-2xs">
              <span className="material-symbols-outlined text-[17px]">
                {isCandidateSources ? "hourglass_top" : "library_books"}
              </span>
            </div>
            <div className="min-w-0">
              <h2 className="font-headline-sm text-xs sm:text-sm font-bold text-on-surface truncate">
                {isCandidateSources
                  ? t("playground.candidate_sources_title", "Nguồn tài liệu ứng viên")
                  : t("playground.inspector_title", "Nguồn tài liệu trích xuất")}
              </h2>
            </div>
          </div>

          {/* View Mode Toggle (Visual PDF vs List) */}
          {citations.length > 0 && (
            <div className="flex items-center p-0.5 rounded-lg bg-surface-container-high border border-outline-variant/30 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode("visual")}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                  viewMode === "visual"
                    ? "bg-surface-container-lowest text-primary shadow-2xs"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
                title={t("citations.viewLivePdf", "Bản xem trước trực quan (PDF)")}
              >
                <span className="material-symbols-outlined text-[14px]">picture_as_pdf</span>
                <span className="hidden sm:inline">{t("citations.viewLivePdf", "Bản xem trước trực quan (PDF)")}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                  viewMode === "list"
                    ? "bg-surface-container-lowest text-primary shadow-2xs"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
                title={t("citations.viewList", "Danh sách trích dẫn")}
              >
                <span className="material-symbols-outlined text-[14px]">format_list_bulleted</span>
                <span className="hidden sm:inline">
                  {t("citations.viewList", "Danh sách trích dẫn")} ({citations.length})
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      {citations.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-2 text-on-surface-variant">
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
      ) : viewMode === "visual" && activeCitation && activeHasPdf ? (
        /* Visual PDF Preview Mode */
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-surface-container-lowest">
          {/* Multiple Citation Switcher Pills */}
          {citations.length > 1 && (
            <div className="px-3 py-1.5 bg-surface-container-low/70 border-b border-outline-variant/20 flex items-center gap-1.5 overflow-x-auto shrink-0 scrollbar-none">
              <span className="text-[10px] font-bold text-on-surface-variant uppercase tracking-wider shrink-0 mr-0.5">
                {t("citations.switch_source", "Nguồn:")}
              </span>
              {citations.map((c) => {
                const isSelected = activeCitation.marker_index === c.marker_index;
                const isXls = isExcelCitation(c);
                const pageNum = c.locator.kind === "page" ? c.locator.page_start : 1;
                return (
                  <button
                    key={`${c.passage_id}-${c.marker_index}`}
                    type="button"
                    onClick={() => onSelect(c.marker_index)}
                    className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-all shrink-0 cursor-pointer ${
                      isSelected
                        ? "bg-amber-300 text-amber-950 border border-amber-400 shadow-2xs"
                        : "bg-surface-container-high text-on-surface-variant hover:bg-surface-container-highest border border-outline-variant/30"
                    }`}
                  >
                    <span className="font-mono">[{c.marker_index}]</span>
                    {isXls && (
                      <span className="text-[10px] px-1 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-bold border border-emerald-300/60">
                        Excel
                      </span>
                    )}
                    <span className="text-[10px] opacity-85">
                      {t("citations.page_short", { defaultValue: `Tr.${pageNum}` })}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Active Citation Quick Info Bar */}
          <div className="px-3 py-2 bg-surface-container-lowest border-b border-outline-variant/20 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.2 rounded bg-amber-300 text-amber-950 border border-amber-400 font-mono text-[11px] font-bold shadow-2xs shrink-0">
                [{activeCitation.marker_index}]
              </span>
              <div className="min-w-0">
                <p
                  className="font-label-md text-xs font-bold text-on-surface truncate"
                  title={citationTitle(activeCitation) ?? ""}
                >
                  {citationTitle(activeCitation)}
                </p>
                <div className="flex items-center gap-1.5 text-[10px] text-on-surface-variant font-code-sm truncate">
                  {activeIsExcel ? (
                    <span className="px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-semibold border border-emerald-300/50">
                      {t("citations.excelOrigin", "Excel (.xlsx)")} ➔ {t("citations.viewingPage", {
                        page: activeCitation.locator.kind === "page" ? activeCitation.locator.page_start : 1,
                        defaultValue: `Trang ${activeCitation.locator.kind === "page" ? activeCitation.locator.page_start : 1}`,
                      })}
                    </span>
                  ) : (
                    activeCitation.locator.kind === "page" && (
                      <span>
                        {t("citations.viewingPage", {
                          page: activeCitation.locator.page_start,
                          defaultValue: `Trang ${activeCitation.locator.page_start}`,
                        })}
                      </span>
                    )
                  )}
                  {activeCitation.access_tag && (
                    <>
                      <span>·</span>
                      <span className="px-1.5 py-0.1 rounded-full bg-primary/10 text-primary border border-primary/20 font-semibold">
                        {activeCitation.access_tag}
                      </span>
                    </>
                  )}
                  {typeof activeCitation.score === "number" && activeCitation.score > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        {t("citations.score", { score: Math.round(activeCitation.score * 100) })}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex items-center gap-1 shrink-0">
              {activeIsExcel && (
                <button
                  type="button"
                  onClick={() => handleDownloadOriginal(activeCitation)}
                  className="px-2 py-1 rounded-lg bg-emerald-100/80 hover:bg-emerald-200 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 transition-colors border border-emerald-300/60 cursor-pointer flex items-center gap-1 text-[11px] font-semibold"
                  title={t("citations.downloadOriginalExcel", "Tải về tệp Excel gốc (.xlsx)")}
                >
                  <span className="material-symbols-outlined text-[15px]">file_download</span>
                  <span className="hidden sm:inline">{t("citations.downloadExcelShort", "Tải Excel")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleOpenOriginal(activeCitation)}
                disabled={openingOriginal}
                className="p-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface-variant hover:text-primary transition-colors border border-outline-variant/30 cursor-pointer"
                title={
                  activeIsExcel
                    ? t("citations.openConvertedPdfTab", "Mở bản PDF chuẩn hóa trong tab mới")
                    : t("citations.openOriginalTab", "Mở tệp gốc trong tab mới")
                }
              >
                <span className="material-symbols-outlined text-[15px]">open_in_new</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenDetail(activeCitation)}
                className="p-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface-variant hover:text-primary transition-colors border border-outline-variant/30 cursor-pointer"
                title={t("citations.openInModal", "Phóng to toàn màn hình")}
              >
                <span className="material-symbols-outlined text-[15px]">open_in_full</span>
              </button>
            </div>
          </div>

          {/* Excel to PDF Relationship Banner */}
          {activeIsExcel && (
            <div className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/30 border-b border-emerald-200/50 dark:border-emerald-800/40 flex items-center justify-between gap-2 text-[11px] text-emerald-900 dark:text-emerald-200 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="material-symbols-outlined text-[15px] text-emerald-600 dark:text-emerald-400 shrink-0">
                  table_chart
                </span>
                <span className="font-semibold text-emerald-800 dark:text-emerald-300 shrink-0">
                  {t("citations.excelOrigin", "Excel (.xlsx)")}
                </span>
                <span className="material-symbols-outlined text-[12px] text-emerald-500 shrink-0">
                  arrow_forward
                </span>
                <span className="truncate">
                  {t(
                    "citations.excelPdfRelationNotice",
                    "Được đối soát qua bản chuyển đổi PDF chuẩn hóa",
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadOriginal(activeCitation)}
                className="inline-flex items-center gap-0.5 text-emerald-900 dark:text-emerald-100 font-bold hover:underline shrink-0 cursor-pointer"
                title={t("citations.downloadOriginalExcel", "Tải về tệp Excel gốc (.xlsx)")}
              >
                <span className="material-symbols-outlined text-[13px]">file_download</span>
                <span>{t("citations.downloadExcelAction", "Tải .xlsx")}</span>
              </button>
            </div>
          )}

          {/* Embedded PDF Canvas Viewer */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
            {canPreviewAsPdf(activeCitation) && (
              <PdfPreview
                documentId={activeCitation.document.document_id!}
                versionId={activeCitation.document.version_id!}
                pageStart={
                  activeCitation.locator.kind === "page" ? activeCitation.locator.page_start : 1
                }
                pageEnd={
                  activeCitation.locator.kind === "page" ? activeCitation.locator.page_end : null
                }
                bbox={
                  activeCitation.locator.kind === "page" ? activeCitation.locator.bbox : null
                }
                snippet={activeCitation.snippet}
                initialScale={0.85}
                maxViewportHeight="h-full flex-1 max-h-none"
                className="h-full border-0 rounded-none shadow-none"
                onOpenModal={() => onOpenDetail(activeCitation)}
              />
            )}
          </div>

          {/* Collapsible Text Snippet Drawer */}
          <div className="border-t border-outline-variant/20 bg-surface-container-low shrink-0">
            <div
              onClick={() => setShowExcerptDrawer((prev) => !prev)}
              className="px-3 py-1.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-surface-container-high transition-colors"
            >
              <div className="flex items-center gap-1.5 text-xs text-on-surface font-semibold">
                <span className="material-symbols-outlined text-[16px] text-amber-600 dark:text-amber-400">
                  description
                </span>
                <span>{t("citations.textExcerpt", "Đoạn trích văn bản")}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    copyExcerpt(activeCitation.snippet);
                  }}
                  className="p-1 rounded text-on-surface-variant hover:text-primary transition-colors"
                  title={t("common.copy", "Sao chép")}
                >
                  <span className="material-symbols-outlined text-[14px]">content_copy</span>
                </button>
                <span className="material-symbols-outlined text-[16px] text-on-surface-variant transition-transform">
                  {showExcerptDrawer ? "expand_more" : "expand_less"}
                </span>
              </div>
            </div>

            {showExcerptDrawer && (
              <div className="p-3 max-h-48 overflow-y-auto bg-surface-container-lowest border-t border-outline-variant/20 text-xs text-on-surface">
                <SnippetMarkdown snippet={activeCitation.snippet} size="compact" />
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Sources List Mode */
        <div className="flex-1 overflow-y-auto p-space-md space-y-3.5 bg-surface">
          {citations.map((c) => (
            <CitationCard
              key={`${c.passage_id}-${c.marker_index}`}
              citation={c}
              domId={citationCardDomId(messageId, c.marker_index)}
              selected={activeMarker === c.marker_index}
              onSelect={onSelect}
              onOpenDetail={onOpenDetail}
              onViewPdf={(target) => {
                onSelect(target.marker_index);
                setViewMode("visual");
              }}
            />
          ))}
        </div>
      )}

      {/* Panel Bottom Status Bar */}
      <div className="p-2.5 bg-surface-container-low border-t border-surface-container-high/60 flex items-center justify-between font-code-sm text-[11px] text-on-surface-variant shrink-0">
        <span className="flex items-center gap-1.5">
          <span className="material-symbols-outlined text-primary text-[15px]">
            {isCandidateSources ? "sync" : "verified"}
          </span>
          <span className="truncate">
            {isCandidateSources
              ? t("playground.candidate_source_status", "Đang đối chiếu nguồn ứng viên...")
              : t("playground.citation_source_status", "Nguồn trích dẫn xác thực")}
          </span>
        </span>
        <span className="text-primary font-semibold font-mono shrink-0">
          {citations.length} {t("playground.sources_count", "nguồn")}
        </span>
      </div>
    </div>
  );
}
