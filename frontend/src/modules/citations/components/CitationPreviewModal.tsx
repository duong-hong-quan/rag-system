"use client";

import { useEffect, useState } from "react";
import { message } from "antd";
import { useTranslation } from "react-i18next";
import { getVersionUrl } from "@/modules/projects/api/documentApi";
import {
  citationTitle,
  isExcelCitation,
  type NormalizedCitation,
} from "@/modules/citations/normalizeCitation";
import { describeCitation } from "@/modules/citations/registry";
import { CitationBadges, CitationBreadcrumb } from "@/modules/citations/components/CitationBadges";
import { SnippetMarkdown } from "@/modules/citations/components/SnippetMarkdown";
import { SnippetTable, tableToTsv } from "@/modules/citations/components/SnippetTable";
import { PdfPreview } from "@/modules/citations/components/PdfPreview";
import { SheetPreview } from "@/modules/citations/components/SheetPreview";

interface CitationPreviewModalProps {
  citation: NormalizedCitation;
  onClose: () => void;
}

/**
 * Detail view of one citation. Mount with `key={passage_id}` so the view mode
 * resets when another citation is opened.
 */
export function CitationPreviewModal({ citation: c, onClose }: CitationPreviewModalProps) {
  const { t } = useTranslation();
  const isExcel = isExcelCitation(c);
  const { document_id: documentId, version_id: versionId } = c.document;
  const canOpenOriginal = Boolean(documentId && versionId);
  const sheetName =
    c.locator.kind === "sheet"
      ? c.locator.sheet
      : "sheet_name" in c && typeof c.sheet_name === "string"
        ? c.sheet_name
        : null;
  const hasSheetGrid = Boolean(documentId && versionId && isExcel && sheetName);
  const hasOriginalPreview = Boolean(
    documentId && versionId && (c.locator.kind === "page" || isExcel || c.locator.kind === "sheet"),
  );

  const [activeTab, setActiveTab] = useState<"excerpt" | "original">(
    hasOriginalPreview ? "original" : "excerpt",
  );
  const [excelMode, setExcelMode] = useState<"sheet" | "pdf">(hasSheetGrid ? "sheet" : "pdf");
  const [viewMode, setViewMode] = useState<"markdown" | "raw">("markdown");
  const [opening, setOpening] = useState(false);
  const { icon, label, sublabel } = describeCitation(c, t);
  const title = citationTitle(c) ?? t("citations.detailTitle", "Chi tiết trích dẫn");
  const snippetTable = c.snippet_table;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copy = (text: string, successMsg: string) => {
    navigator.clipboard.writeText(text);
    message.success(successMsg);
  };

  const handleDownloadExcel = async () => {
    if (!documentId || !versionId) return;
    try {
      const { url } = await getVersionUrl(documentId, versionId, "attachment", "original");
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

  const openOriginal = async () => {
    if (!documentId || !versionId) return;
    setOpening(true);
    try {
      const format = isExcel ? "pdf" : undefined;
      const { url } = await getVersionUrl(documentId, versionId, "inline", format);
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      message.error(t("citations.openOriginalFailed", "Không thể mở tài liệu gốc"));
    } finally {
      setOpening(false);
    }
  };

  const renderExcerpt = () => {
    if (viewMode === "raw") {
      return (
        <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/30 font-mono text-xs text-on-surface whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto break-words [overflow-wrap:anywhere]">
          {c.snippet}
        </div>
      );
    }
    if (c.snippet_table) {
      return <SnippetTable table={c.snippet_table} />;
    }
    return (
      <div className="p-4 rounded-xl bg-surface-container-lowest border-l-4 border-tertiary border border-outline-variant/30 overflow-x-auto">
        <SnippetMarkdown snippet={c.snippet} size="full" />
      </div>
    );
  };

  const renderOriginal = () => {
    if (!documentId || !versionId) return null;
    const pageStart = c.locator.kind === "page" ? c.locator.page_start : 1;
    const pageEnd = c.locator.kind === "page" ? c.locator.page_end : null;
    const bbox = c.locator.kind === "page" ? c.locator.bbox : null;
    const sheetRange = c.locator.kind === "sheet" ? c.locator.range : null;
    const sheetHeaderRange = c.locator.kind === "sheet" ? c.locator.header_range : null;

    return (
      <div className="flex flex-col h-full space-y-3">
        {isExcel && (
          <div className="px-3.5 py-2.5 rounded-xl bg-secondary-container/25 border border-secondary/30 flex flex-wrap items-center justify-between gap-3 text-xs text-on-surface shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="material-symbols-outlined text-[20px] text-secondary shrink-0">
                table_chart
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-on-surface">
                  {t("citations.excelPdfModalTitle", "Tài liệu nguồn là bảng tính Excel (.xlsx)")}
                </p>
                <p className="text-[11px] text-on-surface-variant">
                  {t(
                    "citations.excelPdfModalNotice",
                    "Đối soát trực tiếp trên vùng ô bảng tính gốc hoặc bản PDF chuẩn hóa."
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {hasSheetGrid && (
                <div className="inline-flex rounded-lg bg-surface-container-high p-0.5 border border-outline-variant/30 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setExcelMode("sheet")}
                    className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                      excelMode === "sheet"
                        ? "bg-surface-container-lowest text-primary shadow-2xs"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[14px]">grid_on</span>
                    <span>{t("citations.sheetGridMode", "Bảng tính")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExcelMode("pdf")}
                    className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                      excelMode === "pdf"
                        ? "bg-surface-container-lowest text-primary shadow-2xs"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[14px]">picture_as_pdf</span>
                    <span>PDF</span>
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={handleDownloadExcel}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-semibold text-xs transition-colors shrink-0 shadow-2xs cursor-pointer"
                title={t("citations.downloadOriginalExcel", "Tải về tệp Excel gốc (.xlsx)")}
              >
                <span className="material-symbols-outlined text-[15px]">file_download</span>
                <span>{t("citations.downloadExcelShort", "Tải Excel")}</span>
              </button>
            </div>
          </div>
        )}
        <div className="flex-1 min-h-0">
          {hasSheetGrid && excelMode === "sheet" && sheetName ? (
            <SheetPreview
              documentId={documentId}
              versionId={versionId}
              sheet={sheetName}
              range={sheetRange}
              headerRange={sheetHeaderRange}
            />
          ) : (
            <PdfPreview
              documentId={documentId}
              versionId={versionId}
              pageStart={pageStart}
              pageEnd={pageEnd}
              bbox={bbox}
              snippet={c.snippet}
              sheetName={sheetName}
            />
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-surface-container-lowest rounded-2xl shadow-xl border border-outline-variant/30 w-[94vw] max-w-5xl xl:max-w-6xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 bg-surface-container-low border-b border-surface-container-high flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]">{icon}</span>
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded bg-tertiary-fixed text-on-tertiary-fixed border border-tertiary/40 font-mono text-xs font-bold shadow-2xs">
                  [{c.marker_index}]
                </span>
                <h3 className="font-headline-sm text-sm font-bold text-on-surface truncate max-w-md lg:max-w-xl" title={title}>
                  {title}
                </h3>
                {c.access_tag && (
                  <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 text-[11px] font-semibold">
                    {c.access_tag}
                  </span>
                )}
              </div>
              <div className="font-body-sm text-xs text-on-surface-variant flex items-center gap-1.5 flex-wrap">
                <span>{label}</span>
                {sublabel && (
                  <>
                    <span>·</span>
                    <span>{sublabel}</span>
                  </>
                )}
                {c.passage_id && (
                  <>
                    <span>·</span>
                    <span className="font-code-sm text-[11px] text-outline">
                      {t("citations.passageId", { id: c.passage_id.slice(0, 8), defaultValue: "ID: {{id}}…" })}
                    </span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <CitationBadges citation={c} />
              </div>
              <CitationBreadcrumb items={c.breadcrumb} />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeTab === "excerpt" && (
              <div className="inline-flex rounded-lg bg-surface-container-high p-0.5 text-xs font-medium border border-outline-variant/30">
                {(["markdown", "raw"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setViewMode(mode)}
                    className={`px-2.5 py-1 rounded-md transition-colors font-medium flex items-center gap-1 ${
                      viewMode === mode
                        ? "bg-surface-container-lowest text-primary font-bold shadow-2xs"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]">{mode === "markdown" ? "preview" : "code"}</span>
                    <span className="hidden sm:inline">
                      {mode === "markdown"
                        ? t("playground.format_markdown", "Định dạng")
                        : t("playground.format_raw", "Thô (Raw)")}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-surface-container-high text-on-surface-variant transition-colors cursor-pointer"
              title={t("common.close", "Đóng")}
              aria-label={t("common.close", "Đóng")}
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
        </div>

        {/* View Tabs (Excerpt vs Original Document) */}
        {hasOriginalPreview && (
          <div className="px-5 bg-surface-container-low border-b border-surface-container-high flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("excerpt")}
              className={`px-3 py-2 border-b-2 font-label-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === "excerpt"
                  ? "border-primary text-primary"
                  : "border-transparent text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">menu_book</span>
              <span>{t("citations.tabExcerpt", "Đoạn trích")}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("original")}
              className={`px-3 py-2 border-b-2 font-label-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === "original"
                  ? "border-primary text-primary"
                  : "border-transparent text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">
                {isExcel ? "table_chart" : "picture_as_pdf"}
              </span>
              <span>
                {isExcel
                  ? t("citations.tabExcelSheet", "Bảng tính nguồn (Excel)")
                  : t("citations.tabOriginal", "Tài liệu gốc (PDF)")}
              </span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 bg-surface space-y-4">
          {activeTab === "original" ? (
            renderOriginal()
          ) : (
            <>
              {c.locator.kind === "image" && viewMode === "markdown" && (
                <div className="overflow-hidden rounded-xl border border-outline-variant/30 bg-surface-container-low p-2 flex justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={c.locator.media_url}
                    alt={label}
                    className="max-h-96 w-auto max-w-full rounded-lg object-contain"
                    loading="lazy"
                  />
                </div>
              )}
              {renderExcerpt()}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-surface-container-low border-t border-surface-container-high flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            {canOpenOriginal && (
              <>
                {isExcel && (
                  <button
                    type="button"
                    onClick={handleDownloadExcel}
                    className="px-3.5 py-1.5 rounded-lg border border-secondary/30 bg-secondary-container/25 hover:bg-secondary-container/40 text-secondary font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                    title={t("citations.downloadOriginalExcel", "Tải về tệp Excel gốc (.xlsx)")}
                  >
                    <span className="material-symbols-outlined text-[16px]">file_download</span>
                    <span>{t("citations.downloadExcelShort", "Tải Excel gốc")}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={openOriginal}
                  disabled={opening}
                  className="px-3.5 py-1.5 rounded-lg border border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-high text-primary font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">
                    {opening ? "progress_activity" : isExcel ? "picture_as_pdf" : "open_in_new"}
                  </span>
                  <span>
                    {isExcel
                      ? t("citations.openConvertedPdfTab", "Mở bản PDF chuẩn hóa")
                      : t("citations.openOriginal", "Mở tài liệu gốc")}
                  </span>
                </button>
              </>
            )}
            {snippetTable && (
              <button
                type="button"
                onClick={() =>
                  copy(
                    tableToTsv(snippetTable),
                    t("playground.copied_tsv", "Đã sao chép bảng dưới dạng TSV (dán được vào Excel)!"),
                  )
                }
                className="px-3.5 py-1.5 rounded-lg border border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-high text-on-surface font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">table_chart</span>
                <span>{t("playground.copy_tsv", "Sao chép dạng bảng (Excel)")}</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copy(c.snippet, t("playground.copied_snippet", "Đã sao chép nội dung đoạn trích!"))}
              className="px-3.5 py-1.5 rounded-lg bg-surface-container-highest hover:bg-surface-container-high text-on-surface font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">content_copy</span>
              <span>{t("playground.copy_snippet", "Sao chép đoạn trích")}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs font-semibold transition-colors cursor-pointer"
            >
              {t("common.close", "Đóng")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
