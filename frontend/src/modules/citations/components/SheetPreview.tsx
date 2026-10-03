"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { getSheetGrid, HttpError } from "@/modules/projects/api/documentApi";
import type { CellRect, SheetGrid, SheetGridColumn } from "@/modules/shared/types/api";

interface SheetPreviewProps {
  documentId: string;
  versionId: string;
  sheet: string;
  range: string | null;
  headerRange: string | null;
  padding?: number;
}

type LoadResult =
  | { key: string; status: "ok"; grid: SheetGrid }
  | { key: string; status: "error"; httpStatus: number | null };

const DEFAULT_COL_PX = 96;
const MIN_COL_PX = 40;
const MAX_COL_PX = 320;

function columnLetter(index: number): string {
  let n = index;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Converts an Excel column width (character units) to pixels. */
function columnPx(col: SheetGridColumn | undefined): number {
  if (!col?.width) return DEFAULT_COL_PX;
  return Math.min(MAX_COL_PX, Math.max(MIN_COL_PX, Math.round(col.width * 7 + 5)));
}

function inRect(rect: CellRect | null, row: number, col: number): boolean {
  return (
    rect != null && row >= rect.row_start && row <= rect.row_end && col >= rect.col_start && col <= rect.col_end
  );
}

interface GridModel {
  rowIndices: number[];
  columns: SheetGridColumn[];
  values: Map<string, string>;
  spans: Map<string, { rowSpan: number; colSpan: number }>;
  covered: Set<string>;
}

const cellKey = (row: number, col: number) => `${row}:${col}`;

function buildModel(grid: SheetGrid): GridModel {
  const { window: win } = grid;
  const rowIndices: number[] = [];
  for (let r = win.row_start; r <= win.row_end; r += 1) rowIndices.push(r);

  const byIndex = new Map(grid.columns.map((c) => [c.index, c]));
  const columns: SheetGridColumn[] = [];
  for (let c = win.col_start; c <= win.col_end; c += 1) {
    columns.push(byIndex.get(c) ?? { index: c, letter: columnLetter(c), width: null });
  }

  const values = new Map<string, string>();
  for (const row of grid.rows) {
    for (const cell of row.cells) values.set(cellKey(row.index, cell.col), cell.value);
  }

  const spans = new Map<string, { rowSpan: number; colSpan: number }>();
  const covered = new Set<string>();
  for (const m of grid.merges) {
    const r0 = Math.max(m.row_start, win.row_start);
    const r1 = Math.min(m.row_end, win.row_end);
    const c0 = Math.max(m.col_start, win.col_start);
    const c1 = Math.min(m.col_end, win.col_end);
    if (r1 < r0 || c1 < c0 || (r0 === r1 && c0 === c1)) continue;
    spans.set(cellKey(r0, c0), { rowSpan: r1 - r0 + 1, colSpan: c1 - c0 + 1 });
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        if (r !== r0 || c !== c0) covered.add(cellKey(r, c));
      }
    }
  }
  return { rowIndices, columns, values, spans, covered };
}

/** Classes drawing a single outline around the highlighted rectangle. */
function highlightEdgeClasses(h: CellRect, row: number, col: number, rowSpan: number, colSpan: number): string {
  const classes = ["bg-primary/10"];
  if (row === h.row_start) classes.push("border-t-2 border-t-primary");
  if (row + rowSpan - 1 >= h.row_end) classes.push("border-b-2 border-b-primary");
  if (col === h.col_start) classes.push("border-l-2 border-l-primary");
  if (col + colSpan - 1 >= h.col_end) classes.push("border-r-2 border-r-primary");
  return classes.join(" ");
}

/** Excel-like preview of the worksheet window around a cited range. */
export function SheetPreview({ documentId, versionId, sheet, range, headerRange, padding = 3 }: SheetPreviewProps) {
  const { t } = useTranslation();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<LoadResult | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLTableCellElement | null>(null);

  const requestKey = `${documentId}|${versionId}|${sheet}|${range ?? ""}|${headerRange ?? ""}|${padding}|${attempt}`;

  useEffect(() => {
    const controller = new AbortController();
    getSheetGrid(documentId, versionId, sheet, range, padding, headerRange, controller.signal)
      .then((grid) => setResult({ key: requestKey, status: "ok", grid }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setResult({ key: requestKey, status: "error", httpStatus: err instanceof HttpError ? err.status : null });
      });
    return () => controller.abort();
  }, [documentId, versionId, sheet, range, headerRange, padding, requestKey]);

  const current = result?.key === requestKey ? result : null;
  const grid = current?.status === "ok" ? current.grid : null;
  const model = useMemo(() => (grid ? buildModel(grid) : null), [grid]);

  // Center the first highlighted cell inside the scroll container (not the page).
  useEffect(() => {
    const container = containerRef.current;
    const anchor = anchorRef.current;
    if (!model || !container || !anchor) return;
    const c = container.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    container.scrollTop += a.top - c.top - c.height / 2 + a.height / 2;
    container.scrollLeft += a.left - c.left - 64;
  }, [model]);

  if (!current) {
    return (
      <StateBox icon="progress_activity" spin>
        {t("citations.sheetLoading", "Loading worksheet…")}
      </StateBox>
    );
  }

  if (current.status === "error") {
    const msg =
      current.httpStatus === 415
        ? t("citations.sheetUnsupported", "Preview is only available for .xlsx files")
        : current.httpStatus === 404
          ? t("citations.sheetNotFound", "Worksheet not found in this document version")
          : t("citations.sheetError", "Could not load the worksheet preview");
    return (
      <StateBox icon="error" tone="error">
        <span>{msg}</span>
        {current.httpStatus !== 415 && current.httpStatus !== 404 && (
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="mt-2 px-3 py-1.5 rounded-lg border border-outline-variant/30 bg-surface-container-lowest hover:bg-surface-container-high text-primary font-label-md text-xs font-semibold transition-colors inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]">refresh</span>
            <span>{t("citations.retry", "Retry")}</span>
          </button>
        )}
      </StateBox>
    );
  }

  if (!grid || !model || model.values.size === 0) {
    return <StateBox icon="grid_off">{t("citations.sheetEmpty", "This range contains no data")}</StateBox>;
  }

  const { highlight, header_row: headerRow } = grid;
  const anchorCellKey = highlight ? cellKey(highlight.row_start, highlight.col_start) : null;

  return (
    <div className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest overflow-hidden">
      <div className="px-3 py-2 bg-surface-container-low border-b border-outline-variant/20 flex items-center gap-2 flex-wrap text-xs text-on-surface-variant">
        <span className="material-symbols-outlined text-[16px] text-primary">table_view</span>
        <span className="font-label-md font-semibold text-on-surface">{grid.sheet}</span>
        {grid.range && (
          <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary font-code-sm text-[11px] font-semibold">
            {grid.range}
          </span>
        )}
        {grid.truncated && (
          <span className="ml-auto inline-flex items-center gap-1 text-[11px]">
            <span className="material-symbols-outlined text-[14px]">content_cut</span>
            <span>{t("citations.sheetTruncated", "Preview truncated — showing a limited number of rows")}</span>
          </span>
        )}
      </div>
      <div ref={containerRef} className="relative max-h-[60vh] overflow-auto">
        <table className="border-separate border-spacing-0 text-xs text-on-surface table-fixed">
          <colgroup>
            <col style={{ width: 48 }} />
            {model.columns.map((col) => (
              <col key={col.index} style={{ width: columnPx(col) }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="sticky top-0 left-0 z-20 bg-surface-container-high border-b border-r border-outline-variant/30" />
              {model.columns.map((col) => {
                const active = highlight != null && col.index >= highlight.col_start && col.index <= highlight.col_end;
                return (
                  <th
                    key={col.index}
                    className={`sticky top-0 z-10 px-2 py-1 border-b border-r border-outline-variant/30 font-code-sm text-[11px] font-semibold text-center ${
                      active ? "bg-primary/10 text-primary" : "bg-surface-container-high text-on-surface-variant"
                    }`}
                  >
                    {col.letter || columnLetter(col.index)}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {model.rowIndices.map((row) => {
              const isHeader = headerRow === row;
              const rowActive = highlight != null && row >= highlight.row_start && row <= highlight.row_end;
              return (
                <tr key={row}>
                  <th
                    scope="row"
                    title={isHeader ? t("citations.sheetHeaderRow", "Header row") : undefined}
                    className={`sticky left-0 z-[5] px-1.5 py-1 border-b border-r border-outline-variant/30 font-code-sm text-[11px] text-right ${
                      rowActive
                        ? "bg-primary/10 text-primary font-bold"
                        : "bg-surface-container-high text-on-surface-variant font-medium"
                    }`}
                  >
                    {row}
                  </th>
                  {model.columns.map((col) => {
                    const key = cellKey(row, col.index);
                    if (model.covered.has(key)) return null;
                    const span = model.spans.get(key) ?? { rowSpan: 1, colSpan: 1 };
                    const highlighted = inRect(highlight, row, col.index);
                    const isAnchor = key === anchorCellKey;
                    const tone = highlighted && highlight
                      ? highlightEdgeClasses(highlight, row, col.index, span.rowSpan, span.colSpan)
                      : isHeader
                        ? "bg-surface-container-low font-semibold"
                        : "bg-surface-container-lowest";
                    return (
                      <td
                        key={key}
                        ref={isAnchor ? anchorRef : undefined}
                        rowSpan={span.rowSpan > 1 ? span.rowSpan : undefined}
                        colSpan={span.colSpan > 1 ? span.colSpan : undefined}
                        className={`px-2 py-1 align-top whitespace-pre-wrap break-words border-b border-r border-outline-variant/30 ${tone}`}
                      >
                        {model.values.get(key) ?? ""}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface StateBoxProps {
  icon: string;
  spin?: boolean;
  tone?: "default" | "error";
  children: ReactNode;
}

/** Shared loading / error / empty state for the original-document previews. */
export function StateBox({ icon, spin = false, tone = "default", children }: StateBoxProps) {
  return (
    <div className="min-h-48 rounded-xl border border-outline-variant/30 bg-surface-container-low p-6 flex flex-col items-center justify-center text-center gap-2 text-xs text-on-surface-variant">
      <span
        className={`material-symbols-outlined text-3xl ${tone === "error" ? "text-error" : "text-primary"} ${
          spin ? "animate-spin" : ""
        }`}
      >
        {icon}
      </span>
      {children}
    </div>
  );
}
