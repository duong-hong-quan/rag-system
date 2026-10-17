"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getVersionFileBytes, HttpError } from "@/modules/projects/api/documentApi";
import { StateBox } from "@/modules/citations/components/SheetPreview";

interface PdfPreviewProps {
  documentId: string;
  versionId: string;
  pageStart: number;
  pageEnd?: number | null;
  bbox?: number[] | null;
  snippet?: string | null;
  initialScale?: number;
  autoFitWidth?: boolean;
  maxViewportHeight?: string;
  className?: string;
  onOpenModal?: () => void;
}

type PdfDocProxy = any;

type PdfLoadResult =
  | { key: string; status: "ok"; doc: PdfDocProxy; numPages: number }
  | { key: string; status: "error"; httpStatus: number | null | "unknown" };

export function PdfPreview({
  documentId,
  versionId,
  pageStart,
  pageEnd: _pageEnd,
  bbox,
  snippet,
  initialScale,
  autoFitWidth = true,
  maxViewportHeight,
  className = "",
  onOpenModal,
}: PdfPreviewProps) {
  const { t } = useTranslation();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<PdfLoadResult | null>(null);
  const citationKey = `${documentId}|${versionId}|${pageStart}`;
  const [prevCitationKey, setPrevCitationKey] = useState(citationKey);
  const [currentPage, setCurrentPage] = useState<number>(Math.max(1, pageStart || 1));
  const [scale, setScale] = useState<number>(initialScale ?? 1.0);
  const [isManuallyZoomed, setIsManuallyZoomed] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [textHighlights, setTextHighlights] = useState<
    Array<{ left: number; top: number; width: number; height: number }>
  >([]);

  if (citationKey !== prevCitationKey) {
    setPrevCitationKey(citationKey);
    setCurrentPage(Math.max(1, pageStart || 1));
    setIsManuallyZoomed(false);
  }

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<any>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const unscaledPageSizeRef = useRef<{ width: number; height: number } | null>(null);

  const calculateFitScale = (containerWidth: number, unscaledWidth: number) => {
    if (containerWidth <= 0 || unscaledWidth <= 0) return 1.0;
    const availableWidth = Math.max(100, containerWidth - 36);
    const target = availableWidth / unscaledWidth;
    return Math.max(0.3, Math.min(2.5, Number(target.toFixed(2))));
  };

  const fitToWidth = () => {
    setIsManuallyZoomed(false);
    if (containerRef.current && unscaledPageSizeRef.current) {
      const target = calculateFitScale(
        containerRef.current.clientWidth,
        unscaledPageSizeRef.current.width,
      );
      setScale(target);
    } else if (containerRef.current && canvasRef.current && scale > 0) {
      const containerWidth = containerRef.current.clientWidth;
      const unscaledWidth = canvasRef.current.width / scale;
      if (unscaledWidth > 0 && containerWidth > 0) {
        const target = calculateFitScale(containerWidth, unscaledWidth);
        setScale(target);
      }
    }
  };

  // Auto-fit on container resize
  useEffect(() => {
    if (!autoFitWidth) return;
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;

    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const observer = new ResizeObserver(() => {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        if (!isManuallyZoomed && unscaledPageSizeRef.current && containerRef.current) {
          const containerWidth = containerRef.current.clientWidth;
          if (containerWidth > 100) {
            const target = calculateFitScale(
              containerWidth,
              unscaledPageSizeRef.current.width,
            );
            setScale((prevScale) => {
              if (Math.abs(target - prevScale) >= 0.03) {
                return target;
              }
              return prevScale;
            });
          }
        }
      }, 150);
    });

    observer.observe(container);

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      observer.disconnect();
    };
  }, [autoFitWidth, isManuallyZoomed]);

  const requestKey = `${documentId}|${versionId}|${attempt}`;

  // Load PDF document bytes
  useEffect(() => {
    const controller = new AbortController();
    let isCancelled = false;

    async function loadPdf() {
      try {
        const bytes = await getVersionFileBytes(documentId, versionId, controller.signal, "pdf");
        if (isCancelled) return;

        const pdfjs = await import("pdfjs-dist");
        // Configure worker client-side
        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          try {
            pdfjs.GlobalWorkerOptions.workerSrc = new URL(
              "pdfjs-dist/build/pdf.worker.min.mjs",
              import.meta.url,
            ).toString();
          } catch {
            // Worker fallback
            pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;
          }
        }

        const loadingTask = pdfjs.getDocument({
          data: new Uint8Array(bytes),
          useSystemFonts: true,
        });

        const doc = await loadingTask.promise;
        if (isCancelled) return;

        setResult({ key: requestKey, status: "ok", doc, numPages: doc.numPages });
      } catch (err: unknown) {
        if (controller.signal.aborted || isCancelled) return;
        setResult({
          key: requestKey,
          status: "error",
          httpStatus: err instanceof HttpError ? err.status : "unknown",
        });
      }
    }

    loadPdf();

    return () => {
      isCancelled = true;
      controller.abort();
    };
  }, [documentId, versionId, attempt, requestKey]);

  const current = result?.key === requestKey ? result : null;
  const pdfDoc = current?.status === "ok" ? current.doc : null;
  const numPages = current?.status === "ok" ? current.numPages : 1;
  const errorStatus = current?.status === "error" ? current.httpStatus : null;

  // Render current page to canvas
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let isCancelled = false;

    async function renderPage() {
      if (!pdfDoc || !canvasRef.current) return;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore cancel error
        }
      }

      setRendering(true);
      setTextHighlights([]);
      try {
        const page = await pdfDoc.getPage(currentPage);
        if (isCancelled || !canvasRef.current) return;

        const unscaledViewport = page.getViewport({ scale: 1.0 });
        unscaledPageSizeRef.current = {
          width: unscaledViewport.width,
          height: unscaledViewport.height,
        };

        if (autoFitWidth && !isManuallyZoomed && containerRef.current) {
          const containerWidth = containerRef.current.clientWidth;
          if (containerWidth > 100 && unscaledViewport.width > 0) {
            const fitScale = calculateFitScale(containerWidth, unscaledViewport.width);
            if (Math.abs(fitScale - scale) >= 0.02) {
              setScale(fitScale);
              return;
            }
          }
        }

        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = viewport.width;
        canvas.height = viewport.height;

        const renderContext = {
          canvasContext: ctx,
          viewport,
        };

        const task = page.render(renderContext);
        renderTaskRef.current = task;
        await task.promise;

        if (!isCancelled) {
          setRendering(false);

          const highlights: typeof textHighlights = [];

          // Text-layer highlighting (only on the target page)
          if (currentPage === pageStart && snippet && canvasRef.current) {
            try {
              const textContent = await page.getTextContent();
              if (!isCancelled) {
                // Normalize snippet for fuzzy matching
                const normalizedSnippet = snippet
                  .replace(/[^\p{L}\p{N}\s]/gu, " ")
                  .replace(/\s+/g, " ")
                  .trim()
                  .toLowerCase();
                let searchTerms = normalizedSnippet
                  .slice(0, 200)
                  .split(/\s+/)
                  .filter((w) => w.length > 3);

                if (searchTerms.length === 0) {
                  searchTerms = normalizedSnippet
                    .slice(0, 200)
                    .split(/\s+/)
                    .filter((w) => w.length > 1);
                }

                if (searchTerms.length > 0) {
                  for (const item of textContent.items as any[]) {
                    if (!item.str?.trim() || !item.transform) continue;
                    const itemText = item.str.toLowerCase();
                    // Check if this text item contains any significant word from the snippet
                    const isMatch = searchTerms.some((term) => itemText.includes(term));
                    if (isMatch) {
                      const tx = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
                      const fontHeight = Math.abs(item.transform[3]) * scale;
                      const width = item.width * scale;
                      if (
                        Number.isFinite(tx[0]) &&
                        Number.isFinite(tx[1]) &&
                        Number.isFinite(width) &&
                        Number.isFinite(fontHeight) &&
                        width > 0 &&
                        fontHeight > 0
                      ) {
                        highlights.push({
                          left: tx[0],
                          top: tx[1] - fontHeight,
                          width: width,
                          height: fontHeight * 1.2,
                        });
                      }
                    }
                  }
                }
                setTextHighlights(highlights);
              }
            } catch {
              // Ignore text extraction errors
            }
          } else {
            setTextHighlights([]);
          }

          // Scroll highlight into view if this is the target page
          if (currentPage === pageStart && containerRef.current) {
            const container = containerRef.current;
            if (highlightRef.current) {
              const hl = highlightRef.current;
              const cRect = container.getBoundingClientRect();
              const hRect = hl.getBoundingClientRect();
              container.scrollTop += hRect.top - cRect.top - cRect.height / 3;
            } else if (highlights.length > 0 && highlights[0]) {
              const firstHl = highlights[0];
              container.scrollTop = Math.max(0, firstHl.top + 16 - container.clientHeight / 3);
            }
          }
        }
      } catch (err: any) {
        if (err?.name !== "RenderingCancelledException" && !isCancelled) {
          setRendering(false);
        }
      }
    }

    renderPage();

    return () => {
      isCancelled = true;
      setTextHighlights([]);
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, currentPage, scale, pageStart, snippet, autoFitWidth, isManuallyZoomed]);

  if (!current) {
    return (
      <StateBox icon="progress_activity" spin>
        {t("citations.pdfLoading", "Đang tải tài liệu PDF…")}
      </StateBox>
    );
  }

  if (errorStatus != null) {
    return (
      <StateBox icon="error" tone="error">
        <span>{t("citations.pdfError", "Không thể tải trang PDF")}</span>
        <button
          type="button"
          onClick={() => setAttempt((n) => n + 1)}
          className="mt-2 px-3 py-1.5 rounded-lg border border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-high text-primary font-label-md text-xs font-semibold transition-colors inline-flex items-center gap-1.5"
        >
          <span className="material-symbols-outlined text-[16px]">refresh</span>
          <span>{t("citations.retry", "Thử lại")}</span>
        </button>
      </StateBox>
    );
  }

  const normalizedBbox =
    currentPage === pageStart && Array.isArray(bbox) && bbox.length >= 4
      ? [bbox[0] ?? 0, bbox[1] ?? 0, bbox[2] ?? 0, bbox[3] ?? 0] as const
      : null;
  const hasBbox = normalizedBbox != null && normalizedBbox.some((v) => v > 0);

  return (
    <div className={`rounded-xl border border-outline-variant/30 bg-surface-container-lowest overflow-hidden flex flex-col ${className}`}>
      {/* PDF Toolbar */}
      <div className="px-3 py-2 bg-surface-container-low border-b border-outline-variant/20 flex items-center justify-between gap-2 flex-wrap text-xs text-on-surface-variant">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px] text-red-500">picture_as_pdf</span>
          <span className="font-label-md font-semibold text-on-surface">
            {t("citations.pageTitle", { page: currentPage, total: numPages, defaultValue: `Trang ${currentPage} / ${numPages}` })}
          </span>
          {currentPage !== pageStart && (
            <button
              type="button"
              onClick={() => setCurrentPage(pageStart)}
              className="ml-2 px-2 py-0.5 rounded bg-primary/10 text-primary text-[11px] font-semibold hover:bg-primary/20 transition-colors inline-flex items-center gap-1 cursor-pointer"
              title={t("citations.jumpToCitedPage", "Về trang được trích dẫn")}
            >
              <span className="material-symbols-outlined text-[14px]">my_location</span>
              <span>{t("citations.jumpToPage", { page: pageStart, defaultValue: `Đến trang ${pageStart}` })}</span>
            </button>
          )}
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2">
          {/* Navigation */}
          <div className="flex items-center gap-1 bg-surface-container-high rounded-lg p-0.5 border border-outline-variant/30">
            <button
              type="button"
              disabled={currentPage <= 1 || rendering}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="p-1 rounded text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer"
              title={t("citations.prevPage", "Trang trước")}
            >
              <span className="material-symbols-outlined text-[18px]">navigate_before</span>
            </button>
            <span className="px-2 font-code-sm text-[11px] font-medium text-on-surface">
              {currentPage} / {numPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= numPages || rendering}
              onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
              className="p-1 rounded text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer"
              title={t("citations.nextPage", "Trang sau")}
            >
              <span className="material-symbols-outlined text-[18px]">navigate_next</span>
            </button>
          </div>

          {/* Zoom */}
          <div className="flex items-center gap-1 bg-surface-container-high rounded-lg p-0.5 border border-outline-variant/30">
            <button
              type="button"
              disabled={scale <= 0.3 || rendering}
              onClick={() => {
                setIsManuallyZoomed(true);
                setScale((s) => Math.max(0.3, Number((s - 0.15).toFixed(2))));
              }}
              className="p-1 rounded text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer"
              title={t("citations.zoomOut", "Thu nhỏ")}
            >
              <span className="material-symbols-outlined text-[16px]">zoom_out</span>
            </button>
            <span className="px-1.5 font-code-sm text-[11px] font-medium text-on-surface min-w-[40px] text-center">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              disabled={scale >= 2.5 || rendering}
              onClick={() => {
                setIsManuallyZoomed(true);
                setScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))));
              }}
              className="p-1 rounded text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer"
              title={t("citations.zoomIn", "Phóng to")}
            >
              <span className="material-symbols-outlined text-[16px]">zoom_in</span>
            </button>
            <button
              type="button"
              onClick={fitToWidth}
              className="p-1 rounded text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
              title={t("citations.fitWidth", "Khớp chiều rộng")}
            >
              <span className="material-symbols-outlined text-[16px]">fit_screen</span>
            </button>
          </div>

          {onOpenModal && (
            <button
              type="button"
              onClick={onOpenModal}
              className="p-1 rounded bg-surface-container-high border border-outline-variant/30 text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
              title={t("citations.openInModal", "Phóng to toàn màn hình")}
            >
              <span className="material-symbols-outlined text-[16px]">open_in_full</span>
            </button>
          )}
        </div>
      </div>

      {/* PDF Canvas Viewport */}
      <div
        ref={containerRef}
        className={`relative ${maxViewportHeight || "max-h-[60vh]"} overflow-auto p-3 sm:p-4 flex justify-center bg-surface-container-low/50`}
      >
        <div className="relative inline-block shadow-md rounded bg-white overflow-hidden border border-outline-variant/30">
          <canvas ref={canvasRef} className="block max-w-none" />
          {hasBbox && normalizedBbox && (
            <div
              ref={highlightRef}
              className="absolute pointer-events-none rounded bg-amber-400/25 border-2 border-amber-500 ring-4 ring-amber-400/40 transition-all duration-300 shadow-md animate-pulse"
              style={{
                left: `${normalizedBbox[0] * 100}%`,
                top: `${normalizedBbox[1] * 100}%`,
                width: `${Math.max(0.01, normalizedBbox[2] - normalizedBbox[0]) * 100}%`,
                height: `${Math.max(0.01, normalizedBbox[3] - normalizedBbox[1]) * 100}%`,
              }}
            >
              <span className="absolute -top-3 left-0 px-1.5 py-0.2 rounded bg-amber-500 text-amber-950 font-mono text-[9px] font-black uppercase tracking-wider shadow-xs flex items-center gap-0.5">
                <span className="material-symbols-outlined text-[11px]">verified</span>
                <span>{t("citations.highlighted", "Đoạn trích")}</span>
              </span>
            </div>
          )}
          {textHighlights.length > 0 &&
            textHighlights.map((hl, i) => (
              <div
                key={i}
                className="absolute pointer-events-none rounded-sm bg-amber-300/45 mix-blend-multiply border-b border-amber-500/50"
                style={{
                  left: `${hl.left}px`,
                  top: `${hl.top}px`,
                  width: `${hl.width}px`,
                  height: `${hl.height}px`,
                }}
              />
            ))}
        </div>
      </div>
    </div>
  );
}
