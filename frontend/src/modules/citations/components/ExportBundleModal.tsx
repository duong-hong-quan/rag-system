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

interface ExportBundleModalProps {
  messageContent: string;
  citations: NormalizedCitation[];
  onClose: () => void;
}

interface UniqueSourceDoc {
  documentId: string;
  versionId: string;
  fileName: string;
  title: string;
  isExcel: boolean;
  accessTag: string | null;
  markers: number[];
  pages: number[];
}

export function ExportBundleModal({
  messageContent,
  citations,
  onClose,
}: ExportBundleModalProps) {
  const { t, i18n } = useTranslation();
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [downloadingMap, setDownloadingMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const uniqueDocs: UniqueSourceDoc[] = [];
  const seenVersions = new Set<string>();

  for (const c of citations) {
    const docId = c.document.document_id;
    const verId = c.document.version_id;
    if (!docId || !verId) continue;

    const page = c.locator.kind === "page" ? c.locator.page_start : 1;
    if (!seenVersions.has(verId)) {
      seenVersions.add(verId);
      uniqueDocs.push({
        documentId: docId,
        versionId: verId,
        fileName: c.document.file_name || c.document.title || "document",
        title: citationTitle(c) || c.document.file_name || t("citations.untitledDocument", "Tài liệu"),
        isExcel: isExcelCitation(c),
        accessTag: c.access_tag,
        markers: [c.marker_index],
        pages: [page],
      });
    } else {
      const existing = uniqueDocs.find((d) => d.versionId === verId);
      if (existing) {
        if (!existing.markers.includes(c.marker_index)) {
          existing.markers.push(c.marker_index);
        }
        if (!existing.pages.includes(page)) {
          existing.pages.push(page);
        }
      }
    }
  }

  const generateMarkdownReport = (): string => {
    const locale = i18n.language === "en" ? "en-US" : "vi-VN";
    const timestamp = new Date().toLocaleString(locale);
    const rows = citations
      .map((c) => {
        const isXls = isExcelCitation(c);
        const formatStr = isXls ? "Excel (.xlsx)" : "PDF";
        const locStr =
          c.locator.kind === "page"
            ? t("citations.viewingPage", { page: c.locator.page_start, defaultValue: `Trang ${c.locator.page_start}` })
            : c.locator.kind === "sheet"
              ? c.locator.sheet
              : "-";
        const title = citationTitle(c) || c.document.file_name || t("citations.untitledDocument", "Tài liệu");
        const score = c.score ? `${Math.round(c.score * 100)}%` : "N/A";
        const tag = c.access_tag || "DEFAULT";
        return `| [${c.marker_index}] | **${title}** | ${formatStr} | ${locStr} | ${score} | \`${tag}\` |`;
      })
      .join("\n");

    const snippets = citations
      .map((c) => {
        const title = citationTitle(c) || c.document.file_name || t("citations.untitledDocument", "Tài liệu");
        const locStr =
          c.locator.kind === "page"
            ? t("citations.viewingPage", { page: c.locator.page_start, defaultValue: `Trang ${c.locator.page_start}` })
            : c.locator.kind === "sheet"
              ? c.locator.sheet
              : "-";
        return `### [${c.marker_index}] ${title} (${locStr})\n> ${c.snippet.replace(/\n/g, "\n> ")}\n`;
      })
      .join("\n");

    return `# ${t("citations.exportMdHeader", "BÁO CÁO ĐỐI SOÁT TRÍCH DẪN & TÀI LIỆU NGUỒN (RAG AUDIT REPORT)")}
**${t("citations.exportMdTimestamp", "Thời gian xuất")}:** ${timestamp}  
**${t("citations.exportMetricsCitations", "Đoạn trích dẫn")}:** ${citations.length}  
**${t("citations.exportMetricsDocs", "Tài liệu nguồn")}:** ${uniqueDocs.length}  

---

## 1. ${t("citations.exportAnswerSummary", "Nội dung câu trả lời")}
${messageContent}

---

## 2. ${t("citations.exportMdMatrixTitle", "Bảng đối chiếu nguồn gốc")}
| Marker | ${t("citations.exportMetricsDocs", "Tài liệu nguồn")} | Format | Locator | Score | Tag |
| :---: | :--- | :---: | :---: | :---: | :---: |
${rows}

---

## 3. ${t("citations.textExcerpt", "Đoạn trích văn bản")}
${snippets}
`;
  };

  const handleCopyReport = () => {
    const report = generateMarkdownReport();
    navigator.clipboard.writeText(report);
    message.success(
      t(
        "citations.exportReportCopied",
        "Đã sao chép báo cáo đối soát Markdown vào bộ nhớ tạm!",
      ),
    );
  };

  const handleDownloadMarkdown = () => {
    const report = generateMarkdownReport();
    const blob = new Blob([report], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rag-audit-report-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    message.success(t("common.saved", "Đã lưu tệp báo cáo!"));
  };

  const handleDownloadFile = async (doc: UniqueSourceDoc, format: "original" | "pdf" = "original") => {
    const key = `${doc.versionId}-${format}`;
    setDownloadingMap((prev) => ({ ...prev, [key]: true }));
    try {
      const { url } = await getVersionUrl(doc.documentId, doc.versionId, "attachment", format);
      const a = document.createElement("a");
      a.href = url;
      const extension = format === "pdf" && doc.isExcel ? ".pdf" : "";
      a.download = `${doc.fileName}${extension}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      message.error(t("citations.downloadFailed", "Không thể tải xuống tệp"));
    } finally {
      setDownloadingMap((prev) => ({ ...prev, [key]: false }));
    }
  };

  const handleDownloadAll = async () => {
    if (uniqueDocs.length === 0) return;
    setDownloadingAll(true);
    message.loading({
      content: t("citations.exportDownloadedAll", "Đang bắt đầu tải xuống các tệp nguồn..."),
      duration: 2,
    });

    for (const doc of uniqueDocs) {
      try {
        const { url } = await getVersionUrl(doc.documentId, doc.versionId, "attachment", "original");
        const a = document.createElement("a");
        a.href = url;
        a.download = doc.fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        await new Promise((resolve) => setTimeout(resolve, 350));
      } catch {
        // Skip errored file and continue
      }
    }
    setDownloadingAll(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-surface-container-low border-b border-surface-container-high flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 shadow-2xs">
              <span className="material-symbols-outlined text-[24px]">inventory_2</span>
            </div>
            <div className="min-w-0">
              <h3 className="font-headline-sm text-base font-bold text-on-surface truncate">
                {t("citations.exportBundleTitle", "Gói Báo Cáo Đối Soát & Tài Liệu Nguồn")}
              </h3>
              <p className="text-xs text-on-surface-variant truncate">
                {t(
                  "citations.exportBundleSubtitle",
                  "Tổng hợp trích dẫn chứng cứ và các tệp tài liệu gốc liên quan",
                )}
              </p>
            </div>
          </div>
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

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-surface-container-low border border-outline-variant/30">
            <div className="text-center">
              <span className="text-[10px] text-on-surface-variant font-medium uppercase tracking-wider block">
                {t("citations.exportMetricsCitations", "Đoạn trích dẫn")}
              </span>
              <span className="font-bold text-sm text-primary font-mono">{citations.length}</span>
            </div>
            <div className="text-center border-x border-outline-variant/20">
              <span className="text-[10px] text-on-surface-variant font-medium uppercase tracking-wider block">
                {t("citations.exportMetricsDocs", "Tài liệu nguồn")}
              </span>
              <span className="font-bold text-sm text-on-surface font-mono">{uniqueDocs.length}</span>
            </div>
            <div className="text-center">
              <span className="text-[10px] text-on-surface-variant font-medium uppercase tracking-wider block">
                {t("citations.exportMetricsAudit", "Kiểm toán")}
              </span>
              <span className="font-bold text-sm text-secondary font-mono">
                {t("citations.exportAuditVerified", "Đã xác thực")}
              </span>
            </div>
          </div>

          {/* Response Excerpt */}
          <div className="space-y-1.5">
            <h4 className="font-label-md text-xs font-bold text-on-surface flex items-center gap-1.5">
              <span className="material-symbols-outlined text-primary text-[16px]">chat</span>
              <span>{t("citations.exportAnswerSummary", "Nội dung câu trả lời")}</span>
            </h4>
            <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20 max-h-32 overflow-y-auto text-on-surface-variant leading-relaxed line-clamp-4">
              {messageContent}
            </div>
          </div>

          {/* Included Documents List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-label-md text-xs font-bold text-on-surface flex items-center gap-1.5">
                <span className="material-symbols-outlined text-primary text-[16px]">folder_zip</span>
                <span>{t("citations.exportSourceList", "Danh mục tài liệu nguồn đính kèm")}</span>
              </h4>
              {uniqueDocs.length > 1 && (
                <button
                  type="button"
                  onClick={handleDownloadAll}
                  disabled={downloadingAll}
                  className="font-code-sm text-[11px] text-primary hover:underline font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[13px]">download_for_offline</span>
                  <span>{t("citations.exportDownloadAllSources", "Tải tất cả tệp nguồn")}</span>
                </button>
              )}
            </div>

            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {uniqueDocs.map((doc) => {
                const origKey = `${doc.versionId}-original`;
                return (
                  <div
                    key={doc.versionId}
                    className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 flex items-center justify-between gap-3 shadow-2xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          doc.isExcel
                            ? "bg-secondary-container/35 text-secondary"
                            : "bg-error-container/45 text-error"
                        }`}
                      >
                        <span className="material-symbols-outlined text-[18px]">
                          {doc.isExcel ? "table_chart" : "picture_as_pdf"}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-bold text-on-surface truncate text-xs" title={doc.title}>
                            {doc.title}
                          </p>
                          {doc.isExcel && (
                            <span className="px-1.5 py-0.1 rounded text-[10px] font-bold bg-secondary-container/30 text-secondary border border-secondary/30">
                              Excel
                            </span>
                          )}
                          {doc.accessTag && (
                            <span className="px-1.5 py-0.1 rounded text-[10px] font-semibold bg-primary/10 text-primary border border-primary/20">
                              {doc.accessTag}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-on-surface-variant font-code-sm truncate mt-0.5">
                          {t("citations.exportReferencedMarkers", {
                            markers: doc.markers.map((m) => `[${m}]`).join(", "),
                            pages: doc.pages.join(", "),
                            defaultValue: `Trích dẫn {{markers}} · Trang {{pages}}`,
                          })}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDownloadFile(doc, "original")}
                        disabled={downloadingMap[origKey]}
                        className="px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface border border-outline-variant/30 font-semibold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        title={
                          doc.isExcel
                            ? t("citations.downloadOriginalExcel", "Tải về tệp Excel gốc (.xlsx)")
                            : t("citations.downloadOriginalPdf", "Tải về tệp PDF gốc")
                        }
                      >
                        <span className="material-symbols-outlined text-[14px]">file_download</span>
                        <span>
                          {doc.isExcel
                            ? t("citations.downloadExcelShort", "Tải Excel")
                            : t("common.download", "Tải về")}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Modal Footer with Actions */}
        <div className="p-3.5 bg-surface-container-low border-t border-surface-container-high flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleCopyReport}
              className="px-3 py-1.5 rounded-lg border border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-high text-on-surface font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <span className="material-symbols-outlined text-[16px]">content_copy</span>
              <span>{t("citations.exportCopyReport", "Sao chép báo cáo Markdown")}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="px-3 py-1.5 rounded-lg border border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-high text-on-surface font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <span className="material-symbols-outlined text-[16px]">description</span>
              <span>{t("citations.exportDownloadReport", "Tải báo cáo .md")}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {uniqueDocs.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadAll}
                disabled={downloadingAll}
                className="px-3.5 py-1.5 rounded-lg bg-secondary-container text-on-secondary-container hover:opacity-90 font-label-md text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px]">folder_zip</span>
                <span>{t("citations.exportDownloadAllSources", "Tải tất cả tệp nguồn")}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs font-semibold transition-colors cursor-pointer"
            >
              {t("common.close", "Đóng")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
