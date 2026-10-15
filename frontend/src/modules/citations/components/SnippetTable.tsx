"use client";

import { useState, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TableData } from "@/modules/shared/types/api";

interface SnippetTableProps {
  table: TableData;
  /** Compact mode caps the height for inline cards in inspector. */
  compact?: boolean;
}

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

function cleanHeader(raw: string | undefined, idx: number): string {
  if (!raw) return columnLetter(idx + 1);
  const trimmed = raw.trim();
  if (!trimmed) return columnLetter(idx + 1);
  const match = /^(?:cột|column)\s*(\d+)$/i.exec(trimmed);
  if (match && match[1]) {
    return columnLetter(parseInt(match[1], 10));
  }
  if (/^(?:cột|column)$/i.test(trimmed)) {
    return columnLetter(idx + 1);
  }
  return trimmed;
}

/** Formats cell values intelligently (status badges, dates, IDs, empty placeholders). */
function renderCellValue(val: string | undefined): ReactNode {
  if (val == null || val.trim().length === 0) {
    return <span className="text-outline/40 font-mono">-</span>;
  }
  const trimmed = val.trim();
  const lower = trimmed.toLowerCase();

  // Status badges
  if (
    lower === "done" ||
    lower === "ok" ||
    lower === "pass" ||
    lower === "passed" ||
    lower === "approved" ||
    lower === "hoàn thành" ||
    lower === "đã duyệt" ||
    lower === "yes"
  ) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 whitespace-nowrap">
        {trimmed}
      </span>
    );
  }
  if (
    lower === "ng" ||
    lower === "fail" ||
    lower === "failed" ||
    lower === "rejected" ||
    lower === "từ chối" ||
    lower === "lỗi" ||
    lower === "no"
  ) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20 whitespace-nowrap">
        {trimmed}
      </span>
    );
  }
  if (
    lower === "pending" ||
    lower === "waiting" ||
    lower === "chờ duyệt" ||
    lower === "đang xử lý"
  ) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 whitespace-nowrap">
        {trimmed}
      </span>
    );
  }

  // Date format YYYY-MM-DD or YYYY/MM/DD
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(trimmed)) {
    const dateStr = trimmed.split(" ")[0] ?? trimmed;
    return <span className="font-mono text-[11px] text-on-surface-variant whitespace-nowrap">{dateStr}</span>;
  }

  // Ticket / question ID codes (e.g. Q-123, SCREEN-001, #336)
  if (/^[A-Za-z]+-\d+$/.test(trimmed) || /^#\d+$/.test(trimmed)) {
    return (
      <span className="font-mono font-semibold text-[11px] text-primary whitespace-nowrap">
        {trimmed}
      </span>
    );
  }

  return trimmed;
}

/**
 * Senior-grade Snippet Table Component:
 * 1. Table View: Guaranteed no-letter-dropping with `w-max min-w-full`, `whitespace-nowrap` headers,
 *    sticky header & sticky row-number column, and horizontal scrolling.
 * 2. Record Card View: Responsive key-value layout that completely eliminates horizontal scrolling
 *    on narrow PC sidebars and mobile screens.
 * 3. Smart 2-Column Mapping View: For lookup/status tables, eliminates synthetic headers completely.
 */
export function SnippetTable({ table, compact = false }: SnippetTableProps) {
  const { t } = useTranslation();
  const columnCount = Math.max(table.headers.length, ...table.rows.map((r) => r.length), 0);
  const columns = useMemo(() => Array.from({ length: columnCount }, (_, i) => i), [columnCount]);
  const hasRowNumbers = Array.isArray(table.row_numbers) && table.row_numbers.length > 0;
  const hasHeaders = table.headers.some((h) => h.trim().length > 0);

  // Filter out rows that are entirely empty or whitespace
  const validRows = useMemo(() => {
    return table.rows.filter((row) =>
      row.some((cell) => cell && cell.trim().length > 0 && cell.trim() !== "-")
    );
  }, [table.rows]);

  // For tables with many columns (>4), offer toggle between table and record card view
  const canToggleView = columnCount >= 3;
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  if (columnCount === 0 || validRows.length === 0) {
    return (
      <p className="font-body-sm text-xs text-on-surface-variant">{t("citations.emptyTable", "Empty table")}</p>
    );
  }

  const isGenericOrEmptyHeader = (h: string | undefined, idx: number) => {
    if (!h) return true;
    const trimmed = h.trim();
    if (!trimmed) return true;
    return (
      trimmed === columnLetter(idx + 1) ||
      /^cột\s*\d+$/i.test(trimmed) ||
      /^column\s*\d+$/i.test(trimmed) ||
      /^[A-Z]{1,3}$/i.test(trimmed)
    );
  };

  const allHeadersGenericOrEmpty =
    table.headers.length === 0 || table.headers.every((h, i) => isGenericOrEmptyHeader(h, i));

  // 2-column tables with generic or absent headers are definition/mapping tables (e.g. Status -> Meaning)
  const isTwoColumnMapping = columnCount === 2 && allHeadersGenericOrEmpty;

  const cellPad = compact ? "py-1.5 px-2.5" : "py-2 px-3";

  // Identify primary content columns (longer text like Question, Answer, Mô tả, Content)
  // vs metadata columns (Status, Date, Author, Note)
  const isPrimaryColumn = (colIdx: number) => {
    const header = (table.headers[colIdx] ?? "").toLowerCase();
    return (
      header.includes("question") ||
      header.includes("answer") ||
      header.includes("câu hỏi") ||
      header.includes("trả lời") ||
      header.includes("mô tả") ||
      header.includes("nội dung") ||
      header.includes("description") ||
      header.includes("content") ||
      header.includes("title")
    );
  };

  return (
    <div className="space-y-1.5">
      {/* View Switcher Toolbar (when table has 3+ columns) */}
      {canToggleView && (
        <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-on-surface-variant">
          <span className="font-code-sm text-[10px] text-outline">
            {t("playground.table_rows_cols", {
              rows: table.rows.length,
              cols: columnCount,
              defaultValue: `${table.rows.length} dòng · ${columnCount} cột`,
            })}
          </span>
          <div className="inline-flex rounded-md bg-surface-container-high p-0.5 border border-outline-variant/30">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setViewMode("table");
              }}
              className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 text-[10px] font-semibold ${
                viewMode === "table"
                  ? "bg-surface-container-lowest text-primary shadow-2xs"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
              title={t("playground.view_mode_table_title", "Xem dạng Bảng tính")}
            >
              <span className="material-symbols-outlined text-[13px]">grid_on</span>
              <span>{t("playground.view_mode_table", "Bảng")}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setViewMode("cards");
              }}
              className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 text-[10px] font-semibold ${
                viewMode === "cards"
                  ? "bg-surface-container-lowest text-primary shadow-2xs"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
              title={t("playground.view_mode_cards_title", "Xem dạng Thẻ bản ghi")}
            >
              <span className="material-symbols-outlined text-[13px]">view_agenda</span>
              <span>{t("playground.view_mode_cards", "Thẻ")}</span>
            </button>
          </div>
        </div>
      )}

      {/* Mode A: Smart Key-Value Mapping View for 2-column lookup/status tables */}
      {isTwoColumnMapping ? (
        <div className="rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-2 space-y-1.5 overflow-hidden">
          {validRows.map((row, rIdx) => (
            <div
              key={rIdx}
              className="flex items-start justify-between gap-3 p-1.5 rounded-md hover:bg-surface-container-high/40 transition-colors text-xs border-b border-surface-container-high/40 last:border-b-0"
            >
              <span className="font-semibold text-primary px-2 py-0.5 rounded bg-primary/10 border border-primary/20 shrink-0 font-mono text-[11px]">
                {renderCellValue(row[0])}
              </span>
              <span className="text-on-surface text-right font-medium leading-relaxed">
                {renderCellValue(row[1])}
              </span>
            </div>
          ))}
        </div>
      ) : viewMode === "cards" ? (
        /* Mode B: Record Card View (Ideal for narrow sidebar and mobile screens) */
        <div className={`space-y-2.5 overflow-y-auto ${compact ? "max-h-64" : "max-h-[60vh]"} pr-0.5`}>
          {validRows.map((row, rIdx) => {
            const rowNumber = table.row_numbers?.[rIdx];
            const primaryCols = columns.filter((i) => isPrimaryColumn(i) && (row[i] ?? "").trim());
            const metaCols = columns.filter((i) => !isPrimaryColumn(i) && (row[i] ?? "").trim());

            return (
              <div
                key={rIdx}
                className="rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-2.5 space-y-2 text-xs"
              >
                {/* Row Header Bar */}
                <div className="flex items-center justify-between gap-2 border-b border-surface-container-high/60 pb-1.5">
                  <div className="flex items-center gap-1.5">
                    {rowNumber != null && (
                      <span className="px-1.5 py-0.2 rounded bg-primary/10 text-primary font-code-sm text-[10px] font-bold">
                        #{rowNumber}
                      </span>
                    )}
                    <span className="font-label-sm font-semibold text-on-surface text-[11px]">
                      {table.headers[0] && row[0]
                        ? `${cleanHeader(table.headers[0], 0)}: ${row[0]}`
                        : `Bản ghi #${rIdx + 1}`}
                    </span>
                  </div>
                </div>

                {/* Primary Content (Questions, Answers, Descriptions) */}
                <div className="space-y-1.5">
                  {(primaryCols.length > 0 ? primaryCols : columns.slice(0, 2)).map((i) => {
                    const header = cleanHeader(table.headers[i], i);
                    const val = row[i];
                    if (!val?.trim()) return null;
                    return (
                      <div key={i} className="space-y-0.5">
                        {header && (
                          <div className="text-[10px] font-semibold text-on-surface-variant uppercase tracking-wider">
                            {header}
                          </div>
                        )}
                        <div className="text-xs text-on-surface font-normal leading-relaxed whitespace-pre-wrap break-words bg-surface-container-low/60 rounded p-1.5">
                          {renderCellValue(val)}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Metadata Grid (Dates, Statuses, IDs) */}
                {metaCols.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1 border-t border-surface-container-high/40 text-[11px]">
                    {metaCols.map((i) => {
                      const header = cleanHeader(table.headers[i], i);
                      const val = row[i];
                      return (
                        <div key={i} className="flex flex-col bg-surface-container-low/40 rounded px-1.5 py-1">
                          <span className="text-[9px] font-medium text-on-surface-variant/80 truncate" title={header}>
                            {header}
                          </span>
                          <span className="font-medium text-on-surface truncate mt-0.5">
                            {renderCellValue(val)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* Mode C: Spreadsheet Table View (Guaranteed no letter-dropping, smooth scroll) */
        <div
          className={`overflow-x-auto overflow-y-auto rounded-lg border border-outline-variant/30 bg-surface-container-lowest ${
            compact ? "max-h-56" : "max-h-[60vh]"
          }`}
        >
          <table className="min-w-full w-max text-left border-collapse table-auto">
            {hasHeaders && (
              <thead className="sticky top-0 z-10">
                <tr className="bg-surface-container-low text-xs text-on-surface-variant border-b border-surface-container-high/60">
                  {hasRowNumbers && (
                    <th
                      className={`${cellPad} sticky left-0 z-20 bg-surface-container-low font-semibold text-on-surface-variant font-code-sm whitespace-nowrap border-r border-outline-variant/30 shadow-[1px_0_0_0_rgba(0,0,0,0.06)]`}
                    >
                      {t("citations.rowNumber", "Row")}
                    </th>
                  )}
                  {columns.map((i) => (
                    <th
                      key={i}
                      className={`${cellPad} font-semibold text-on-surface whitespace-nowrap min-w-[5.5rem] sm:min-w-[7rem] max-w-[20rem] align-top text-xs border-r border-outline-variant/15 last:border-r-0`}
                    >
                      {cleanHeader(table.headers[i], i)}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody className="text-xs divide-y divide-outline-variant/20 text-on-surface">
              {validRows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-surface-container-high/40 transition-colors">
                  {hasRowNumbers && (
                    <td
                      className={`${cellPad} sticky left-0 z-[5] bg-surface-container-low font-code-sm text-on-surface-variant whitespace-nowrap align-top border-r border-outline-variant/20 font-semibold`}
                    >
                      {table.row_numbers?.[rIdx] ?? ""}
                    </td>
                  )}
                  {columns.map((i) => (
                    <td
                      key={i}
                      className={`${cellPad} whitespace-pre-wrap break-words align-top min-w-[6.5rem] max-w-[22rem] border-r border-outline-variant/15 last:border-r-0`}
                    >
                      {renderCellValue(row[i])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Serialises a table as TSV so it can be pasted into Excel / Sheets. */
export function tableToTsv(table: TableData): string {
  const escape = (v: string) => (/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [table.headers, ...table.rows].map((r) => r.map(escape).join("\t"));
  return lines.join("\n");
}
