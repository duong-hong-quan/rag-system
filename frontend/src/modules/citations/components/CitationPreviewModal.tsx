"use client";

import { useEffect, useState } from "react";
import { message } from "antd";
import { useTranslation } from "react-i18next";
import { getVersionUrl } from "@/modules/projects/api/documentApi";
import { TabularSnippetViewer } from "@/modules/chat/components/TabularSnippetViewer";
import { citationTitle, type NormalizedCitation } from "@/modules/citations/normalizeCitation";
import { describeCitation } from "@/modules/citations/registry";
import { CitationBadges, CitationBreadcrumb } from "@/modules/citations/components/CitationBadges";
import { SnippetMarkdown } from "@/modules/citations/components/SnippetMarkdown";
import { SnippetTable, tableToTsv } from "@/modules/citations/components/SnippetTable";
import { SheetPreview } from "@/modules/citations/components/SheetPreview";
import { PdfPreview } from "@/modules/citations/components/PdfPreview";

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
  const [activeTab, setActiveTab] = useState<"excerpt" | "original">("excerpt");
  const [viewMode, setViewMode] = useState<"markdown" | "raw">("markdown");
  const [opening, setOpening] = useState(false);
  const { icon, label, sublabel } = describeCitation(c, t);
  const title = citationTitle(c) ?? t("citations.detailTitle", "Citation detail");
  const { document_id: documentId, version_id: versionId } = c.document;
  const canOpenOriginal = Boolean(documentId && versionId);
  const hasOriginalPreview = Boolean(
    documentId && versionId && (c.locator.kind === "sheet" || c.locator.kind === "page"),
  );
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

  // Reuses the same signed-URL helper as the /documents page.
  const openOriginal = async () => {
    if (!documentId || !versionId) return;
    setOpening(true);
    try {
      const { url } = await getVersionUrl(documentId, versionId, "inline");
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      message.error(t("citations.openOriginalFailed", "Could not open the original document"));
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
    if (c.locator.kind === "sheet") {
      // Legacy fallback: v1 sheet citations only carry a markdown snippet.
      return (
        <div className="rounded-xl border border-outline-variant/30 overflow-hidden bg-surface-container-lowest">
          <TabularSnippetViewer
            snippet={c.snippet}
            fileName={c.document.file_name ?? c.document.title ?? undefined}
            sheetName={c.locator.sheet}
            compact={false}
          />
        </div>
      );
    }
    return (
      <div className="p-4 rounded-xl bg-surface-container-lowest border-l-4 border-amber-400 border border-outline-variant/30 overflow-x-auto">
        <SnippetMarkdown snippet={c.snippet} size="full" />
      </div>
    );
  };

  const renderOriginal = () => {
    if (!documentId || !versionId) return null;
    if (c.locator.kind === "sheet") {
      return (
        <SheetPreview
          documentId={documentId}
          versionId={versionId}
          sheet={c.locator.sheet}
          range={c.locator.range}
          headerRange={c.locator.header_range}
        />
      );
    }
    if (c.locator.kind === "page") {
      return (
        <PdfPreview
          documentId={documentId}
          versionId={versionId}
          pageStart={c.locator.page_start}
          pageEnd={c.locator.page_end}
          bbox={c.locator.bbox}
          snippet={c.snippet}
        />
      );
    }
    return null;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-surface-container-lowest rounded-2xl shadow-xl border border-outline-variant/30 w-[94vw] max-w-5xl xl:max-w-6xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in duration-200"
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
                <span className="px-2 py-0.5 rounded bg-amber-300 text-amber-950 border border-amber-400 font-mono text-xs font-bold shadow-2xs">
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
              className="p-1.5 rounded-lg hover:bg-surface-container-high text-on-surface-variant transition-colors"
              title={t("common.close", "Đóng")}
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
              className={`px-3 py-2 border-b-2 font-label-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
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
              className={`px-3 py-2 border-b-2 font-label-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeTab === "original"
                  ? "border-primary text-primary"
                  : "border-transparent text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">
                {c.locator.kind === "sheet" ? "table_view" : "picture_as_pdf"}
              </span>
              <span>{t("citations.tabOriginal", "Tài liệu gốc")}</span>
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
          <div className="flex items-center gap-2">
            {canOpenOriginal && (
              <button
                type="button"
                onClick={openOriginal}
                disabled={opening}
                className="px-3.5 py-1.5 rounded-lg border border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-high text-primary font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px]">{opening ? "progress_activity" : "description"}</span>
                <span>{t("citations.openOriginal", "Open original document")}</span>
              </button>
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
                className="px-3.5 py-1.5 rounded-lg border border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-high text-on-surface font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5"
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
              className="px-3.5 py-1.5 rounded-lg bg-surface-container-highest hover:bg-surface-container-high text-on-surface font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px]">content_copy</span>
              <span>{t("playground.copy_snippet", "Sao chép đoạn trích")}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs font-semibold transition-colors"
            >
              {t("common.close", "Đóng")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
