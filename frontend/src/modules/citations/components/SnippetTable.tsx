"use client";

import { useTranslation } from "react-i18next";
import type { TableData } from "@/modules/shared/types/api";

interface SnippetTableProps {
  table: TableData;
  /** Compact mode caps the height for inline cards. */
  compact?: boolean;
}

/**
 * Renders a structured `snippet_table` directly (no markdown re-parsing).
 * Styling mirrors the /documents table; cells keep their original line breaks.
 */
export function SnippetTable({ table, compact = false }: SnippetTableProps) {
  const { t } = useTranslation();
  const columnCount = Math.max(table.headers.length, ...table.rows.map((r) => r.length), 0);
  const columns = Array.from({ length: columnCount }, (_, i) => i);
  const hasRowNumbers = Array.isArray(table.row_numbers) && table.row_numbers.length > 0;
  const hasHeaders = table.headers.some((h) => h.trim().length > 0);
  const cellPad = compact ? "py-1.5 px-2" : "py-2.5 px-3";

  if (columnCount === 0) {
    return (
      <p className="font-body-sm text-xs text-on-surface-variant">{t("citations.emptyTable", "Empty table")}</p>
    );
  }

  return (
    <div
      className={`overflow-auto rounded-lg border border-outline-variant/30 bg-surface-container-lowest ${
        compact ? "max-h-56" : "max-h-[60vh]"
      }`}
    >
      <table className="w-full text-left border-collapse">
        {hasHeaders && (
          <thead className="sticky top-0 z-10">
            <tr className="bg-surface-container-low text-xs text-on-surface-variant border-b border-surface-container-high/60">
              {hasRowNumbers && (
                <th className={`${cellPad} font-semibold text-on-surface-variant font-code-sm whitespace-nowrap`}>
                  {t("citations.rowNumber", "Row")}
                </th>
              )}
              {columns.map((i) => (
                <th key={i} className={`${cellPad} font-semibold text-on-surface whitespace-pre-wrap align-top`}>
                  {table.headers[i] ?? ""}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody className="text-xs divide-y divide-outline-variant/20 text-on-surface">
          {table.rows.map((row, rIdx) => (
            <tr key={rIdx} className="hover:bg-surface-container-high/40 transition-colors">
              {hasRowNumbers && (
                <td
                  className={`${cellPad} bg-surface-container-low font-code-sm text-on-surface-variant whitespace-nowrap align-top`}
                >
                  {table.row_numbers?.[rIdx] ?? ""}
                </td>
              )}
              {columns.map((i) => (
                <td key={i} className={`${cellPad} whitespace-pre-wrap break-words align-top min-w-[6rem]`}>
                  {row[i] ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Serialises a table as TSV so it can be pasted into Excel / Sheets. */
export function tableToTsv(table: TableData): string {
  const escape = (v: string) => (/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [table.headers, ...table.rows].map((r) => r.map(escape).join("\t"));
  return lines.join("\n");
}
