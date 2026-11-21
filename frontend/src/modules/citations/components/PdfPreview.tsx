"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
  sheetName?: string | null;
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

// Singleton in-memory document proxy cache + in-flight promise deduplicator to eliminate
// duplicate network downloads across SSE (sources -> done) transitions, StrictMode, and citation switches.
const pdfDocumentCache = new Map<string, { doc: PdfDocProxy; numPages: number }>();
const pdfInFlightCache = new Map<string, Promise<{ doc: PdfDocProxy; numPages: number }>>();

async function fetchAndParsePdfOnce(
  cacheKey: string,
  documentId: string,
  versionId: string,
): Promise<{ doc: PdfDocProxy; numPages: number }> {
  const existing = pdfDocumentCache.get(cacheKey);
  if (existing) return existing;

  const inFlight = pdfInFlightCache.get(cacheKey);
  if (inFlight) return inFlight;

  const task = (async () => {
    try {
      const bytes = await getVersionFileBytes(documentId, versionId, undefined, "pdf");
      const pdfjs = await import("pdfjs-dist");
      if (!pdfjs.GlobalWorkerOptions.workerSrc) {
        try {
          pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
        } catch {
          pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;
        }
      }

      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(bytes),
        useSystemFonts: true,
      });

      const doc = await loadingTask.promise;
      const entry = { doc, numPages: doc.numPages };
      pdfDocumentCache.set(cacheKey, entry);
      return entry;
    } finally {
      pdfInFlightCache.delete(cacheKey);
    }
  })();

  pdfInFlightCache.set(cacheKey, task);
  return task;
}

export function PdfPreview({
  documentId,
  versionId,
  pageStart,
  pageEnd: _pageEnd,
  bbox,
  snippet,
  sheetName,
  initialScale,
  autoFitWidth = true,
  maxViewportHeight,
  className = "",
  onOpenModal,
}: PdfPreviewProps) {
  const { t } = useTranslation();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<PdfLoadResult | null>(null);
  const citationKey = `${documentId}|${versionId}|${pageStart}|${sheetName ?? ""}|${snippet?.slice(0, 40) ?? ""}`;
  const [prevCitationKey, setPrevCitationKey] = useState(citationKey);
  const [resolvedTargetPage, setResolvedTargetPage] = useState<number>(Math.max(1, pageStart || 1));
  const [currentPage, setCurrentPage] = useState<number>(Math.max(1, pageStart || 1));
  const [scale, setScale] = useState<number>(initialScale ?? 1.0);
  const [isManuallyZoomed, setIsManuallyZoomed] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [unionHighlight, setUnionHighlight] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  if (citationKey !== prevCitationKey) {
    setPrevCitationKey(citationKey);
    const initialPage = Math.max(1, pageStart || 1);
    setResolvedTargetPage(initialPage);
    setCurrentPage(initialPage);
    setIsManuallyZoomed(false);
    setUnionHighlight(null);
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

  // Load PDF document bytes with local worker, in-flight deduplication, and in-memory cache
  useEffect(() => {
    let isCancelled = false;

    async function loadPdf() {
      try {
        const cacheKey = `${documentId}|${versionId}`;
        const loaded = await fetchAndParsePdfOnce(cacheKey, documentId, versionId);
        if (isCancelled) return;
        setResult({ key: requestKey, status: "ok", doc: loaded.doc, numPages: loaded.numPages });
      } catch (err: unknown) {
        if (isCancelled) return;
        setResult({
          key: requestKey,
          status: "error",
          httpStatus: err instanceof HttpError ? err.status : "unknown",
        });
      }
    }

    void loadPdf();

    return () => {
      isCancelled = true;
    };
  }, [documentId, versionId, attempt, requestKey]);

  const current = result?.key === requestKey ? result : null;
  const pdfDoc = current?.status === "ok" ? current.doc : null;
  const numPages = current?.status === "ok" ? current.numPages : 1;

  // Auto-detect target page when starting page is default 1 (e.g., for Excel citations)
  useEffect(() => {
    if (!pdfDoc || numPages <= 1 || pageStart > 1) return;
    if (!sheetName && !snippet) return;

    let isCancelled = false;

    async function detectTargetPage() {
      try {
        const cleanSheet = sheetName ? sheetName.toLowerCase().trim() : null;

        // Extract key search terms and phrase from snippet for matching across pages
        const cleanSnippet = (snippet || "")
          .replace(/[^\p{L}\p{N}\s]/gu, " ")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
        let terms = cleanSnippet
          .split(/\s+/)
          .filter((w) => w.length > 3)
          .slice(0, 15);

        if (terms.length === 0) {
          terms = cleanSnippet
            .split(/\s+/)
            .filter((w) => w.length > 1)
            .slice(0, 15);
        }

        const samplePhrase = cleanSnippet.slice(0, 40).trim();

        let bestPage = 1;
        let bestScore = 0;

        for (let p = 1; p <= numPages; p++) {
          if (isCancelled) return;
          const page = await pdfDoc.getPage(p);
          const textContent = await page.getTextContent();
          const pageText = (textContent.items as any[])
            .map((it) => it.str || "")
            .join(" ")
            .toLowerCase();

          let score = 0;
          if (cleanSheet && (pageText.includes(`sheet: ${cleanSheet}`) || pageText.includes(cleanSheet))) {
            score += 10;
          }

          if (samplePhrase.length >= 8 && pageText.includes(samplePhrase)) {
            score += 20;
          }

          if (terms.length > 0) {
            const matchedTerms = terms.filter((term) => pageText.includes(term));
            score += matchedTerms.length;
          }

          if (score > bestScore) {
            bestScore = score;
            bestPage = p;
            // Early stop if very high confidence match found
            if (score >= (cleanSheet ? 14 : 20)) {
              break;
            }
          }
        }

        if (!isCancelled && bestScore > 0) {
          setResolvedTargetPage(bestPage);
          setCurrentPage((prev) => (bestPage !== prev ? bestPage : prev));
        }
      } catch {
        // Fallback to default page on error
      }
    }

    detectTargetPage();

    return () => {
      isCancelled = true;
    };
  }, [pdfDoc, numPages, sheetName, snippet, pageStart]);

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
      setUnionHighlight(null);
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

          // Text-layer highlighting with Union Bounding Box clustering
          if (snippet && canvasRef.current) {
            try {
              const textContent = await page.getTextContent();
              if (!isCancelled) {
                // Normalize snippet for matching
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
                  let minLeft = Infinity;
                  let minTop = Infinity;
                  let maxRight = -Infinity;
                  let maxBottom = -Infinity;
                  let matchCount = 0;

                  for (const item of textContent.items as any[]) {
                    if (!item.str?.trim() || !item.transform) continue;
                    const itemText = item.str.toLowerCase();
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
                        const left = tx[0];
                        const top = tx[1] - fontHeight;
                        const right = left + width;
                        const bottom = top + fontHeight * 1.2;

                        if (left < minLeft) minLeft = left;
                        if (top < minTop) minTop = top;
                        if (right > maxRight) maxRight = right;
                        if (bottom > maxBottom) maxBottom = bottom;
                        matchCount++;
                      }
                    }
                  }

                  if (matchCount > 0 && Number.isFinite(minLeft) && Number.isFinite(minTop)) {
                    const padding = 6;
                    setUnionHighlight({
                      left: Math.max(0, minLeft - padding),
                      top: Math.max(0, minTop - padding),
                      width: Math.min(viewport.width, maxRight - minLeft + padding * 2),
                      height: Math.min(viewport.height, maxBottom - minTop + padding * 2),
                    });
                  } else {
                    setUnionHighlight(null);
                  }
                }
              }
            } catch {
              // Ignore text extraction errors
            }
          } else {
            setUnionHighlight(null);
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
      setUnionHighlight(null);
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, currentPage, scale, pageStart, snippet, autoFitWidth, isManuallyZoomed]);

  const targetPage = resolvedTargetPage || Math.max(1, pageStart || 1);
  const normalizedBbox = useMemo(() => {
    if (currentPage === targetPage && Array.isArray(bbox) && bbox.length >= 4) {
      return [bbox[0] ?? 0, bbox[1] ?? 0, bbox[2] ?? 0, bbox[3] ?? 0] as const;
    }
    return null;
  }, [currentPage, targetPage, bbox]);
  const hasBbox = normalizedBbox != null && normalizedBbox.some((v) => v > 0);

  // Scroll highlight into view when bounding box is mounted or updated
  useEffect(() => {
    if (
      (unionHighlight || (hasBbox && normalizedBbox && currentPage === (pageStart || 1))) &&
      containerRef.current &&
      highlightRef.current
    ) {
      const container = containerRef.current;
      const hl = highlightRef.current;
      const cRect = container.getBoundingClientRect();
      const hRect = hl.getBoundingClientRect();
      container.scrollTop += hRect.top - cRect.top - cRect.height / 3;
    }
  }, [unionHighlight, hasBbox, normalizedBbox, currentPage, pageStart]);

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

  return (
    <div className={`rounded-xl border border-outline-variant/30 bg-surface-container-lowest overflow-hidden flex flex-col ${className}`}>
      {/* PDF Toolbar */}
      <div className="px-3 py-2 bg-surface-container-low border-b border-outline-variant/20 flex items-center justify-between gap-2 flex-wrap text-xs text-on-surface-variant">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px] text-error">picture_as_pdf</span>
          <span className="font-label-md font-semibold text-on-surface">
            {t("citations.pageTitle", { page: currentPage, total: numPages, defaultValue: `Trang ${currentPage} / ${numPages}` })}
          </span>
          {currentPage !== targetPage && (
            <button
              type="button"
              onClick={() => setCurrentPage(targetPage)}
              className="ml-2 px-2 py-0.5 rounded bg-primary/10 text-primary text-[11px] font-semibold hover:bg-primary/20 transition-colors inline-flex items-center gap-1 cursor-pointer"
              title={t("citations.jumpToCitedPage", "Về trang được trích dẫn")}
            >
              <span className="material-symbols-outlined text-[14px]">my_location</span>
              <span>{t("citations.jumpToPage", { page: targetPage, defaultValue: `Đến trang ${targetPage}` })}</span>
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
              aria-label={t("citations.prevPage", "Trang trước")}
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
              aria-label={t("citations.nextPage", "Trang sau")}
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
              aria-label={t("citations.zoomOut", "Thu nhỏ")}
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
              aria-label={t("citations.zoomIn", "Phóng to")}
            >
              <span className="material-symbols-outlined text-[16px]">zoom_in</span>
            </button>
            <button
              type="button"
              onClick={fitToWidth}
              className="p-1 rounded text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
              title={t("citations.fitWidth", "Khớp chiều rộng")}
              aria-label={t("citations.fitWidth", "Khớp chiều rộng")}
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
              aria-label={t("citations.openInModal", "Phóng to toàn màn hình")}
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
          {hasBbox && normalizedBbox && currentPage === (pageStart || 1) ? (
            <div
              ref={highlightRef}
              className="absolute pointer-events-none rounded-lg bg-tertiary/20 border-2 border-tertiary ring-4 ring-tertiary/30 transition-all duration-300 shadow-md animate-pulse"
              style={{
                left: `${normalizedBbox[0] * 100}%`,
                top: `${normalizedBbox[1] * 100}%`,
                width: `${Math.max(0.01, normalizedBbox[2] - normalizedBbox[0]) * 100}%`,
                height: `${Math.max(0.01, normalizedBbox[3] - normalizedBbox[1]) * 100}%`,
              }}
            >
              <span className="absolute -top-3 left-2 px-1.5 py-0.5 rounded bg-tertiary text-on-tertiary font-code-sm text-[9px] font-black uppercase tracking-wider shadow-xs flex items-center gap-0.5">
                <span className="material-symbols-outlined text-[11px]">verified</span>
                <span>{t("citations.highlighted", "Đoạn trích")}</span>
              </span>
            </div>
          ) : unionHighlight ? (
            <div
              ref={highlightRef}
              className="absolute pointer-events-none rounded-lg bg-tertiary/20 border-2 border-tertiary ring-4 ring-tertiary/30 transition-all duration-300 shadow-md animate-pulse"
              style={{
                left: `${unionHighlight.left}px`,
                top: `${unionHighlight.top}px`,
                width: `${unionHighlight.width}px`,
                height: `${unionHighlight.height}px`,
              }}
            >
              <span className="absolute -top-3 left-2 px-1.5 py-0.5 rounded bg-tertiary text-on-tertiary font-code-sm text-[9px] font-black uppercase tracking-wider shadow-xs flex items-center gap-0.5">
                <span className="material-symbols-outlined text-[11px]">verified</span>
                <span>{t("citations.highlighted", "Đoạn trích")}</span>
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
