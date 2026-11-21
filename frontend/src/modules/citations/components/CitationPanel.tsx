"use client";

import { useEffect, useRef, useState } from "react";
import { App } from "antd";
import { useTranslation } from "react-i18next";
import type { NormalizedCitation } from "@/modules/citations/normalizeCitation";
import { citationTitle, isExcelCitation } from "@/modules/citations/normalizeCitation";
import { CitationCard } from "@/modules/citations/components/CitationCard";
import { PdfPreview } from "@/modules/citations/components/PdfPreview";
import { SheetPreview } from "@/modules/citations/components/SheetPreview";
import { SnippetMarkdown } from "@/modules/citations/components/SnippetMarkdown";
import { SnippetTable } from "@/modules/citations/components/SnippetTable";
import { useSourceFileActions } from "@/modules/citations/hooks/useSourceFileActions";

interface CitationPanelProps {
  /** Assistant message whose citations are displayed. */
  messageId: string | null;
  citations: NormalizedCitation[];
  /** Selected marker within `messageId`, if any. */
  activeMarker: number | null;
  onSelect: (marker: number) => void;
  onOpenDetail: (citation: NormalizedCitation) => void;
  isCandidateSources?: boolean;
  /** Phrases of the answer that cite `c`, used to highlight its excerpt. */
  getHighlightTerms?: (c: NormalizedCitation) => string[];
}

export function citationCardDomId(messageId: string | null, marker: number): string {
  return `citation-card-${messageId ?? "none"}-${marker}`;
}

/** Retrieval inspector: header, dual-mode (visual PDF/Sheet preview or sources list), footer. */
export function CitationPanel({
  messageId,
  citations,
  activeMarker,
  onSelect,
  onOpenDetail,
  isCandidateSources = false,
  getHighlightTerms,
}: CitationPanelProps) {
  const { message } = App.useApp();
  const { t } = useTranslation();

  const canPreviewVisually = (c: NormalizedCitation | null | undefined): boolean =>
    Boolean(
      c &&
        c.document.document_id &&
        c.document.version_id &&
        (c.locator.kind === "page" || c.locator.kind === "sheet" || isExcelCitation(c)),
    );

  const hasAnyVisual = citations.some(canPreviewVisually);

  const [viewMode, setViewMode] = useState<"visual" | "list">(hasAnyVisual ? "visual" : "list");
  const [prevMessageId, setPrevMessageId] = useState(messageId);
  const [prevActiveMarker, setPrevActiveMarker] = useState(activeMarker);
  const [showExcerptDrawer, setShowExcerptDrawer] = useState(false);
  // Excel → PDF conversions render whole sheets as tiny pages; default to the readable excerpt.
  const [excelPdfMode, setExcelPdfMode] = useState(false);
  const { opening: openingOriginal, openOriginal, downloadOriginal } = useSourceFileActions();
  const pillsRef = useRef<HTMLDivElement>(null);

  if (messageId !== prevMessageId) {
    setPrevMessageId(messageId);
    setExcelPdfMode(false);
    if (hasAnyVisual && viewMode !== "visual") {
      setViewMode("visual");
    }
  }

  if (activeMarker !== prevActiveMarker) {
    setPrevActiveMarker(activeMarker);
    if (activeMarker != null && hasAnyVisual && viewMode !== "visual") {
      setViewMode("visual");
    }
  }

  useEffect(() => {
    if (activeMarker == null || viewMode !== "list") return;
    const el = document.getElementById(citationCardDomId(messageId, activeMarker));
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [messageId, activeMarker, viewMode]);

  const activeCitation =
    (activeMarker != null ? citations.find((c) => c.marker_index === activeMarker) : null) ??
    citations[0];

  const activeHasVisual = canPreviewVisually(activeCitation);
  const activeTerms = activeCitation && getHighlightTerms ? getHighlightTerms(activeCitation) : [];
  const activeIsExcel = isExcelCitation(activeCitation);
  const activeSheetName =
    activeCitation?.locator?.kind === "sheet"
      ? activeCitation.locator.sheet
      : activeCitation && "sheet_name" in activeCitation && typeof activeCitation.sheet_name === "string"
        ? activeCitation.sheet_name
        : null;
  const activeSheetRange =
    activeCitation?.locator?.kind === "sheet" ? activeCitation.locator.range : null;
  const activeHeaderRange =
    activeCitation?.locator?.kind === "sheet" ? activeCitation.locator.header_range : null;
  const activeHasSheetGrid = Boolean(
    activeIsExcel &&
      activeSheetName &&
      activeCitation?.document.document_id &&
      activeCitation.document.version_id,
  );
  // Excel source without a sheet grid: show the excerpt as the main view unless the user asks for PDF.
  const showExcelExcerpt = activeIsExcel && !activeHasSheetGrid && !excelPdfMode;

  const activeIndex = activeCitation
    ? citations.findIndex((c) => c.marker_index === activeCitation.marker_index)
    : -1;
  const goTo = (offset: number) => {
    if (citations.length < 2 || activeIndex < 0) return;
    const next = citations[(activeIndex + offset + citations.length) % citations.length];
    if (next) onSelect(next.marker_index);
  };

  // Keep the active source pill visible when the selection comes from the chat column.
  useEffect(() => {
    if (viewMode !== "visual" || !activeCitation) return;
    const pill = pillsRef.current?.querySelector<HTMLElement>(
      `[data-marker="${activeCitation.marker_index}"]`,
    );
    pill?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }, [viewMode, activeCitation]);

  const copyExcerpt = (text: string) => {
    navigator.clipboard.writeText(text);
    message.success(t("common.copied", "Đã sao chép!"));
  };

  return (
    <div data-testid="citation-panel" className="flex-1 flex flex-col h-full overflow-hidden bg-surface">
      {/* Panel Top Header */}
      <div className="px-space-md py-2.5 bg-surface-container-low border-b border-surface-container-high shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 shadow-2xs">
              <span className="material-symbols-outlined text-[17px]">
                {isCandidateSources ? "hourglass_top" : "library_books"}
              </span>
            </div>
            <h2
              className="font-headline-sm text-xs sm:text-sm font-bold text-on-surface truncate"
              title={
                isCandidateSources
                  ? t("playground.candidate_sources_title", "Nguồn tài liệu ứng viên")
                  : t("playground.inspector_title", "Nguồn đối soát")
              }
            >
              {isCandidateSources
                ? t("playground.candidate_sources_title", "Nguồn tài liệu ứng viên")
                : t("playground.inspector_title", "Nguồn đối soát")}
            </h2>
          </div>

          {/* Compact View Mode Toggle so header title never truncates */}
          {citations.length > 0 && (
            <div className="flex items-center p-0.5 rounded-lg bg-surface-container-high border border-outline-variant/30 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode("visual")}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  viewMode === "visual"
                    ? "bg-surface-container-lowest text-primary shadow-2xs"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
                title={t("citations.viewLivePdf", "Bản xem trước trực quan")}
              >
                <span className="material-symbols-outlined text-[14px]">
                  {activeIsExcel && activeSheetName ? "table_view" : "picture_as_pdf"}
                </span>
                <span>{t("citations.viewLiveShort", "Trực quan")}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  viewMode === "list"
                    ? "bg-surface-container-lowest text-primary shadow-2xs"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
                title={t("citations.viewList", "Danh sách trích dẫn")}
              >
                <span className="material-symbols-outlined text-[14px]">format_list_bulleted</span>
                <span>
                  {t("citations.viewListShort", "Danh sách")} ({citations.length})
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
      ) : viewMode === "visual" && activeCitation && activeHasVisual ? (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-surface-container-lowest">
          {/* Multiple Citation Switcher Pills */}
          {citations.length > 1 && (
            <div
              ref={pillsRef}
              role="tablist"
              aria-label={t("citations.switch_source", "Nguồn:")}
              className="px-3 py-1.5 bg-surface-container-low/70 border-b border-outline-variant/20 flex items-center gap-1.5 overflow-x-auto shrink-0 scrollbar-none"
            >
              <span className="text-[10px] font-bold text-on-surface-variant uppercase tracking-wider shrink-0 mr-0.5">
                {t("citations.switch_source", "Nguồn:")}
              </span>
              {citations.map((c) => {
                const isSelected = activeCitation.marker_index === c.marker_index;
                const isXls = isExcelCitation(c);
                const pageNum = c.locator?.kind === "page" ? c.locator.page_start : 1;
                const sheet = c.locator?.kind === "sheet" ? c.locator.sheet : null;
                return (
                  <button
                    key={`${c.passage_id}-${c.marker_index}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    data-marker={c.marker_index}
                    title={citationTitle(c) ?? undefined}
                    onClick={() => onSelect(c.marker_index)}
                    className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition-all shrink-0 cursor-pointer ${
                      isSelected
                        ? "bg-tertiary-fixed text-on-tertiary-fixed border border-tertiary/40 shadow-2xs"
                        : "bg-surface-container-high text-on-surface-variant hover:bg-surface-container-highest border border-outline-variant/30"
                    }`}
                  >
                    <span className="font-mono">[{c.marker_index}]</span>
                    {isXls ? (
                      sheet && <span className="text-[10px] font-medium opacity-85 max-w-[100px] truncate">{sheet}</span>
                    ) : (
                      <span className="text-[10px] font-medium opacity-85">
                        {t("citations.page_short", { page: pageNum, defaultValue: `Tr.${pageNum}` })}
                      </span>
                    )}
                  </button>
                );
              })}
              <div className="flex items-center rounded-lg border border-outline-variant/30 bg-surface-container-lowest shrink-0 ml-auto sticky right-0 shadow-2xs">
                <button
                  type="button"
                  onClick={() => goTo(-1)}
                  className="p-1 rounded-l-lg text-on-surface-variant hover:text-primary hover:bg-surface-container-high transition-colors cursor-pointer"
                  title={t("citations.prevSource", "Nguồn trước")}
                  aria-label={t("citations.prevSource", "Nguồn trước")}
                >
                  <span className="material-symbols-outlined text-[16px]">chevron_left</span>
                </button>
                <span
                  className="px-1 font-code-sm text-[10px] text-on-surface-variant tabular-nums select-none"
                  aria-live="polite"
                >
                  {t("citations.sourcePosition", {
                    current: activeIndex + 1,
                    total: citations.length,
                    defaultValue: `${activeIndex + 1}/${citations.length}`,
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => goTo(1)}
                  className="p-1 rounded-r-lg text-on-surface-variant hover:text-primary hover:bg-surface-container-high transition-colors cursor-pointer"
                  title={t("citations.nextSource", "Nguồn tiếp theo")}
                  aria-label={t("citations.nextSource", "Nguồn tiếp theo")}
                >
                  <span className="material-symbols-outlined text-[16px]">chevron_right</span>
                </button>
              </div>
            </div>
          )}

          {/* Active Citation Quick Info Bar */}
          <div className="px-3 py-2 bg-surface-container-lowest border-b border-outline-variant/20 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.2 rounded bg-tertiary-fixed text-on-tertiary-fixed border border-tertiary/40 font-mono text-[11px] font-bold shadow-2xs shrink-0">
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
                    <span className="px-1.5 py-0.2 rounded bg-secondary-container/30 text-secondary font-semibold border border-secondary/30 truncate">
                      {t("citations.excelOrigin", "Bảng tính Excel (.xlsx)")}
                      {activeSheetName ? (
                        <> · {t("citations.viewingSheet", { sheet: activeSheetName, defaultValue: `Sheet: ${activeSheetName}` })}</>
                      ) : null}
                    </span>
                  ) : (
                    activeCitation.locator?.kind === "page" && (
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
                      <span className="text-secondary font-medium">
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
                  onClick={() => downloadOriginal(activeCitation)}
                  aria-label={t("citations.downloadOriginalExcel", "Tải về tệp Excel gốc (.xlsx)")}
                  className="px-2 py-1 rounded-lg bg-secondary-container/30 hover:bg-secondary-container/45 text-secondary transition-colors border border-secondary/30 cursor-pointer flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap"
                  title={t("citations.downloadOriginalExcel", "Tải về tệp Excel gốc (.xlsx)")}
                >
                  <span className="material-symbols-outlined text-[15px]">file_download</span>
                  <span className="hidden xl:inline">{t("citations.downloadExcelShort", "Tải Excel")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openOriginal(activeCitation)}
                disabled={openingOriginal}
                className="p-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface-variant hover:text-primary transition-colors border border-outline-variant/30 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                title={
                  activeIsExcel
                    ? t("citations.openConvertedPdfTab", "Mở bản PDF chuẩn hóa trong tab mới")
                    : t("citations.openOriginalTab", "Mở tệp gốc trong tab mới")
                }
                aria-label={
                  activeIsExcel
                    ? t("citations.openConvertedPdfTab", "Mở bản PDF chuẩn hóa trong tab mới")
                    : t("citations.openOriginalTab", "Mở tệp gốc trong tab mới")
                }
              >
                <span className={`material-symbols-outlined text-[15px] ${openingOriginal ? "animate-spin" : ""}`}>
                  {openingOriginal ? "progress_activity" : "open_in_new"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onOpenDetail(activeCitation)}
                className="p-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface-variant hover:text-primary transition-colors border border-outline-variant/30 cursor-pointer"
                title={t("citations.openInModal", "Phóng to toàn màn hình")}
                aria-label={t("citations.openInModal", "Phóng to toàn màn hình")}
              >
                <span className="material-symbols-outlined text-[15px]">open_in_full</span>
              </button>
            </div>
          </div>

          {/* Embedded Sheet Grid or PDF Canvas Viewer */}
          <div className="flex-1 min-h-0 flex flex-col overflow-auto relative">
            {activeIsExcel && !activeHasSheetGrid && (
              <div className="px-3 py-1.5 border-b border-outline-variant/20 bg-surface-container-low flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] text-on-surface-variant truncate">
                  {showExcelExcerpt
                    ? t("citations.excelExcerptHint", "Hiển thị nội dung ô được trích dẫn từ bảng tính")
                    : t("citations.excelPdfHint", "Bản PDF chuyển đổi từ bảng tính — có thể khó đọc")}
                </span>
                <div className="inline-flex rounded-lg bg-surface-container-high p-0.5 border border-outline-variant/30 text-[11px] shrink-0">
                  <button
                    type="button"
                    onClick={() => setExcelPdfMode(false)}
                    aria-pressed={!excelPdfMode}
                    className={`px-2 py-0.5 rounded-md font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                      !excelPdfMode
                        ? "bg-surface-container-lowest text-primary shadow-2xs"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[14px]">table_rows</span>
                    <span>{t("citations.tabExcerpt", "Đoạn trích")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExcelPdfMode(true)}
                    aria-pressed={excelPdfMode}
                    className={`px-2 py-0.5 rounded-md font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                      excelPdfMode
                        ? "bg-surface-container-lowest text-primary shadow-2xs"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[14px]">picture_as_pdf</span>
                    <span>{t("citations.pdfMode", "PDF")}</span>
                  </button>
                </div>
              </div>
            )}
            {showExcelExcerpt ? (
              <div className="p-3 flex-1 min-h-0 overflow-auto">
                <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 border-l-4 border-l-tertiary text-sm text-on-surface">
                  {activeCitation.snippet_table ? (
                    <SnippetTable table={activeCitation.snippet_table} highlightTerms={activeTerms} />
                  ) : (
                    <SnippetMarkdown snippet={activeCitation.snippet} size="full" highlightTerms={activeTerms} />
                  )}
                </div>
              </div>
            ) : activeHasSheetGrid && activeSheetName && activeCitation.document.document_id && activeCitation.document.version_id ? (
              <div className="p-2.5 flex-1 min-h-0 overflow-auto">
                <SheetPreview
                  documentId={activeCitation.document.document_id}
                  versionId={activeCitation.document.version_id}
                  sheet={activeSheetName}
                  range={activeSheetRange}
                  headerRange={activeHeaderRange}
                />
              </div>
            ) : (
              activeCitation.document.document_id &&
              activeCitation.document.version_id && (
                <PdfPreview
                  documentId={activeCitation.document.document_id}
                  versionId={activeCitation.document.version_id}
                  pageStart={
                    activeCitation.locator.kind === "page" ? activeCitation.locator.page_start : 1
                  }
                  pageEnd={
                    activeCitation.locator.kind === "page" ? activeCitation.locator.page_end : null
                  }
                  bbox={
                    activeCitation.locator.kind === "page" ? activeCitation.locator.bbox : null
                  }
                  sheetName={activeSheetName}
                  snippet={activeCitation.snippet}
                  maxViewportHeight="h-full flex-1 max-h-none"
                  className="h-full border-0 rounded-none shadow-none"
                  onOpenModal={() => onOpenDetail(activeCitation)}
                />
              )
            )}
          </div>

          {/* Collapsible Text Snippet Drawer (hidden when the excerpt is already the main view) */}
          <div hidden={showExcelExcerpt} className="border-t border-outline-variant/20 bg-surface-container-low shrink-0">
            <div className="px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-surface-container-high transition-colors">
              <button
                type="button"
                onClick={() => setShowExcerptDrawer((prev) => !prev)}
                aria-expanded={showExcerptDrawer}
                aria-controls="citation-excerpt-drawer"
                className="flex-1 min-w-0 flex items-center gap-1.5 text-xs text-on-surface font-semibold cursor-pointer text-left"
              >
                <span className="material-symbols-outlined text-[16px] text-tertiary shrink-0">
                  description
                </span>
                <span className="shrink-0">{t("citations.textExcerpt", "Đoạn trích văn bản")}</span>
                {!showExcerptDrawer && activeCitation.snippet && (
                  <span className="min-w-0 truncate font-normal text-[11px] text-on-surface-variant">
                    — {activeCitation.snippet.replace(/\s+/g, " ").trim()}
                  </span>
                )}
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => copyExcerpt(activeCitation.snippet)}
                  className="p-1 rounded text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
                  title={t("common.copy", "Sao chép")}
                  aria-label={t("common.copy", "Sao chép")}
                >
                  <span className="material-symbols-outlined text-[14px]">content_copy</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowExcerptDrawer((prev) => !prev)}
                  className="p-1 rounded text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
                  aria-label={
                    showExcerptDrawer
                      ? t("citations.collapseExcerpt", "Thu gọn đoạn trích")
                      : t("citations.expandExcerpt", "Mở rộng đoạn trích")
                  }
                >
                  <span className="material-symbols-outlined text-[16px]">
                    {showExcerptDrawer ? "expand_more" : "expand_less"}
                  </span>
                </button>
              </div>
            </div>

            {showExcerptDrawer && (
              <div id="citation-excerpt-drawer" className="p-3 max-h-48 overflow-y-auto bg-surface-container-lowest border-t border-outline-variant/20 text-xs text-on-surface">
                <SnippetMarkdown snippet={activeCitation.snippet} size="compact" highlightTerms={activeTerms} />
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
              highlightTerms={getHighlightTerms?.(c)}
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
        <span className="flex items-center gap-1.5 min-w-0">
          <span className="material-symbols-outlined text-primary text-[15px] shrink-0">
            {isCandidateSources ? "sync" : "verified"}
          </span>
          <span className="truncate">
            {isCandidateSources
              ? t("playground.candidate_source_status", "Đang đối chiếu nguồn ứng viên...")
              : t("playground.citation_source_status", "Nguồn trích dẫn xác thực")}
          </span>
        </span>
        <span className="text-primary font-semibold font-mono shrink-0 whitespace-nowrap">
          {t("citations.sourcesCount", {
            count: citations.length,
            defaultValue: `${citations.length} nguồn`,
          })}
        </span>
      </div>
    </div>
  );
}
