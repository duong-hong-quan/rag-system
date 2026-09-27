"use client";

import React, { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { message } from "antd";

interface TabularSnippetViewerProps {
  snippet: string;
  fileName?: string;
  sheetName?: string | null;
  compact?: boolean;
}

interface ParsedTableData {
  sheetName?: string;
  leadText?: string;
  headers: string[];
  rows: string[][];
  trailingText?: string;
}

// Cleans raw CKEditor HTML table tags into structured rows if present
function parseHtmlTable(html: string): { headers: string[]; rows: string[][] } | null {
  if (typeof window === "undefined") return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    const table = doc.querySelector("table");
    if (!table) return null;

    const trList = Array.from(table.querySelectorAll("tr"));
    if (trList.length === 0) return null;

    const allRows: string[][] = trList.map((tr) =>
      Array.from(tr.querySelectorAll("th, td")).map((cell) => cell.textContent?.trim() || "")
    ).filter((r) => r.some((c) => c.length > 0));

    if (allRows.length === 0) return null;

    const maxCols = Math.max(...allRows.map((r) => r.length));
    const normalized = allRows.map((r) => [...r, ...Array(maxCols - r.length).fill("")]);

    return {
      headers: normalized[0] || [],
      rows: normalized.slice(1),
    };
  } catch {
    return null;
  }
}

/**
 * Determines whether a citation should be rendered in dedicated spreadsheet mode
 * (TabularSnippetViewer) vs formatted rich-text document mode (ReactMarkdown).
 */
export function isTabularCitation(
  snippet?: string | null,
  fileName?: string | null,
  sheetName?: string | null
): boolean {
  if (!snippet) return false;
  const name = (fileName || "").toLowerCase();

  // 1. Definite spreadsheet files or sheet citations: always use spreadsheet tabular viewer
  if (sheetName || /\.(xlsx?|csv|tsv)$/i.test(name)) {
    return true;
  }

  const parsed = parseTabularData(snippet);
  if (!parsed || parsed.rows.length === 0) return false;

  // 2. Definite document/ticket files: always use document markdown viewer
  // (e.g. openproject_ticket_*.md, README.md, report.pdf, manual.docx)
  if (/\.(md|markdown|txt|pdf|docx?|html?|json)$/i.test(name)) return false;

  // 3. Untitled or unknown extensions:
  // Only classify as tabular if it has a valid tabular structure AND no long prose paragraphs
  const proseLength = (parsed.leadText?.trim().length || 0) + (parsed.trailingText?.trim().length || 0);
  if (proseLength > 80) return false;

  return true;
}

// Parses snippet text containing Markdown tables or pipe-separated lines
export function parseTabularData(snippet: string): ParsedTableData | null {
  if (!snippet) return null;

  // 1. Check for HTML table tags only if snippet is primarily a standalone table (not a full ticket)
  if (snippet.includes("<table") || snippet.includes("<figure")) {
    const htmlParsed = parseHtmlTable(snippet);
    if (htmlParsed && htmlParsed.headers.length > 1) {
      const cleanLead = snippet
        .replace(/<figure[\s\S]*?<\/figure>/gi, "")
        .replace(/<table[\s\S]*?<\/table>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .trim();
      if (cleanLead.length <= 80) {
        return {
          leadText: cleanLead,
          headers: htmlParsed.headers,
          rows: htmlParsed.rows,
        };
      }
      return null;
    }
  }

  // 2. Check for pipe-delimited tables or lines
  if (!snippet.includes("|")) return null;

  const rawLines = snippet.split("\n");
  let sheetName: string | undefined;
  const leadLines: string[] = [];
  const tableLines: string[] = [];
  const trailingLines: string[] = [];

  let tableStarted = false;
  let tableEnded = false;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (trimmed.startsWith("### Sheet:") || trimmed.startsWith("## Sheet:")) {
      sheetName = trimmed.replace(/^#{2,3}\s*Sheet:\s*/i, "").trim();
      continue;
    }

    // Handle lines starting with '>'
    if (trimmed.startsWith(">")) {
      const clean = trimmed.replace(/^>+\s*/, "").trim();

      // Check if this line is metadata banner (key-value) vs data table row
      const isMetadata =
        /(\*\*(?:Project name|Screen name|Created by|Created date|Sample|Tester by|Testcase name)\*\*|specification)/i.test(clean) ||
        (clean.includes(":") && clean.split("|").length <= 2);

      if (isMetadata && !tableStarted) {
        if (!sheetName) {
          const metaMatch = clean.match(/\*\*(?:Screen name|Sheet|Màn hình|Screen|Testcase name)\*\*:\s*([^|\n*]+)/i);
          if (metaMatch && metaMatch[1]) {
            sheetName = metaMatch[1].trim();
          }
        }
        leadLines.push(trimmed);
        continue;
      }

      // If it has pipes and is not metadata banner, treat as table row (even if prefixed with '>')
      if (clean.includes("|") && clean.split("|").length >= 2) {
        if (!tableEnded) {
          tableStarted = true;
          tableLines.push(clean);
          continue;
        }
      }

      if (!tableStarted) {
        leadLines.push(trimmed);
      } else {
        tableEnded = true;
        trailingLines.push(trimmed);
      }
      continue;
    }

    // Section headers, images or image annotation lines outside table
    if (
      trimmed.startsWith("#") ||
      trimmed.startsWith("!") ||
      /^[*-]\s+\*\*Image\*\*/i.test(trimmed)
    ) {
      if (!tableStarted) {
        leadLines.push(trimmed);
      } else {
        tableEnded = true;
        trailingLines.push(trimmed);
      }
      continue;
    }

    // Clean bullet prefix (e.g. "* ", "- ") to inspect row content
    const cleanLine = trimmed.replace(/^[*-]\s+/, "");
    const isTableRow =
      cleanLine.startsWith("|") ||
      (cleanLine.includes("|") && cleanLine.split("|").length >= 2);

    if (isTableRow && !tableEnded) {
      tableStarted = true;
      tableLines.push(cleanLine);
    } else {
      if (!tableStarted) {
        leadLines.push(trimmed);
      } else {
        // If table has started, check if this line is an indented bullet / continuation note
        if (/^[*-]\s+/.test(trimmed) && tableLines.length > 0) {
          tableLines[tableLines.length - 1] += ` / ${cleanLine}`;
        } else {
          tableEnded = true;
          trailingLines.push(trimmed);
        }
      }
    }
  }

  if (tableLines.length === 0) return null;

  // Parse lines with pipes into cell rows
  const parsedRows: string[][] = [];
  let separatorIndex = -1;

  tableLines.forEach((tl, idx) => {
    // Check if separator line e.g. |---|---| or |:---|:---|
    const isSep = /^\|?(\s*:?-+:?\s*\|)+\s*$/.test(tl);
    if (isSep) {
      if (separatorIndex === -1) separatorIndex = idx;
      return;
    }

    // Split by pipe
    const cleanTl = tl.replace(/^[*-]\s+/, "");
    const rawCells = cleanTl.split("|").map((c) => c.trim());
    if (cleanTl.startsWith("|") && rawCells.length > 0 && rawCells[0] === "") rawCells.shift();
    if (cleanTl.endsWith("|") && rawCells.length > 0 && rawCells[rawCells.length - 1] === "") rawCells.pop();

    if (rawCells.length > 0 && rawCells.some((c) => c.length > 0)) {
      parsedRows.push(rawCells);
    }
  });

  if (parsedRows.length === 0) return null;

  // Determine headers and rows
  const maxCols = Math.max(...parsedRows.map((r) => r.length));
  if (maxCols <= 1) return null;

  const normalizedRows = parsedRows.map((r) => [...r, ...Array(maxCols - r.length).fill("")]);

  let headers: string[] = [];
  let rows: string[][] = [];

  if (separatorIndex === 1 && normalizedRows.length > 1) {
    headers = normalizedRows[0] || [];
    rows = normalizedRows.slice(1);
  } else {
    // Robust heuristic: check if row 0 is actually an item/data row rather than a header
    const firstRow = normalizedRows[0] || [];
    const firstCell = (firstRow[0] || "").trim();
    const secondRowFirstCell = (normalizedRows[1]?.[0] || "").trim();

    // Check for item/row numbering pattern (e.g. "NO.4", "NO.5", "1", "2", "#3", "Mục 4")
    const isItemIndex = (val: string) => /^(no\.?|stt|#|item|mục)?\s*\d+(\.|\b)/i.test(val);
    const row0IsItem = isItemIndex(firstCell);
    const row1IsItem = isItemIndex(secondRowFirstCell);

    // If first row has long descriptive cells (> 50 chars), or both rows have item numbering,
    // then row 0 is definitely DATA, NOT a column header
    const row0HasLongText = firstRow.some((c) => c.length > 50);
    const row0IsData = (row0IsItem && row1IsItem) || row0HasLongText;

    if (!row0IsData) {
      const isHeaderCell = (c: string) => {
        const lower = c.trim().toLowerCase();
        return (
          lower.length > 0 &&
          lower.length < 35 &&
          /^(stt|no\.?|no|id|mã|loại|type|status|trạng thái|câu hỏi|question|answer|trả lời|người|hành vi|action|subject|tiêu đề|date|ngày|chức năng|mô tả|description|ghi chú|note|kết quả|result|tên|name|bước|step|cột\s*\d+)/i.test(
            lower
          )
        );
      };

      const matchCount = firstRow.filter(isHeaderCell).length;
      if (matchCount >= 1 && normalizedRows.length > 1) {
        headers = firstRow;
        rows = normalizedRows.slice(1);
      } else {
        headers = [];
        rows = normalizedRows;
      }
    } else {
      headers = [];
      rows = normalizedRows;
    }
  }

  // 3. Prune empty columns across all rows (and headers if generic/empty)
  if (rows.length > 0) {
    const colCount = Math.max(headers.length, ...rows.map((r) => r.length));
    const isGenericHeader = (h: string) => /^cột\s*\d+$/i.test(h.trim()) || !h.trim() || h.trim() === "-";
    const activeIndices: number[] = [];

    for (let c = 0; c < colCount; c++) {
      const headerVal = (headers[c] || "").trim();
      const hasMeaningfulHeader = headerVal && !isGenericHeader(headerVal);
      const hasData = rows.some((r) => {
        const val = (r[c] || "").trim();
        return val && val !== "-" && val !== "N/A" && val !== "None";
      });

      if (hasData || hasMeaningfulHeader) {
        activeIndices.push(c);
      }
    }

    if (activeIndices.length > 0 && activeIndices.length < colCount) {
      headers = activeIndices.map(
        (c, idx) => headers[c] || (idx === 0 ? "STT / Mã" : idx === 1 ? "Nội dung / Mô tả" : `Cột ${idx + 1}`)
      );
      rows = rows.map((r) => activeIndices.map((c) => r[c] || ""));
    }
  }

  // If headers still empty or generic, assign clean friendly headers
  if (headers.length === 0) {
    const colCount = rows[0]?.length || maxCols;
    headers = Array.from({ length: colCount }, (_, i) => {
      if (i === 0) return "STT / Mã";
      if (i === 1) return "Nội dung / Mô tả";
      if (i === 2) return "Ghi chú";
      return `Cột ${i + 1}`;
    });
  }

  return {
    sheetName,
    leadText: leadLines.join("\n"),
    headers,
    rows,
    trailingText: trailingLines.join("\n"),
  };
}

function renderFormattedCell(val: string) {
  if (!val) return <span className="text-outline/40 italic">-</span>;

  const trimmed = val.trim();
  const lower = trimmed.toLowerCase();

  // Status badges: Yes / No / Answered / Closed / Pending / OK / Skip / NG / Pass / Fail
  if (
    lower === "yes" ||
    lower === "có" ||
    lower === "pass" ||
    lower === "ok" ||
    lower === "đã duyệt" ||
    lower === "passed"
  ) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.2 rounded font-semibold text-[10px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300/60">
        {trimmed}
      </span>
    );
  }
  if (
    lower === "no" ||
    lower === "không" ||
    lower === "fail" ||
    lower === "ng" ||
    lower === "failed" ||
    lower === "từ chối" ||
    lower === "block" ||
    lower === "blocked"
  ) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.2 rounded font-semibold text-[10px] bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300/60">
        {trimmed}
      </span>
    );
  }
  if (
    lower === "skip" ||
    lower === "skipped" ||
    lower === "bỏ qua" ||
    lower === "n/a" ||
    lower === "na"
  ) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.2 rounded font-semibold text-[10px] bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-300/60">
        {trimmed}
      </span>
    );
  }

  // Question/Ticket Code: Q-156, #27399, etc.
  if (/^[QTPqtp]-\d+$/.test(trimmed) || /^#\d+$/.test(trimmed)) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.2 rounded font-mono font-bold text-[10px] bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/60">
        {trimmed}
      </span>
    );
  }

  // Date values: YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const datePart = trimmed.split(" ")[0];
    return <span className="font-mono text-[11px] text-on-surface-variant">{datePart}</span>;
  }

  return <span>{trimmed}</span>;
}

export function TabularSnippetViewer({
  snippet,
  fileName,
  sheetName,
  compact = false,
}: TabularSnippetViewerProps) {
  const { t } = useTranslation();
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  const tableData = useMemo(() => parseTabularData(snippet), [snippet]);
  const effectiveSheetName = sheetName || tableData?.sheetName;

  const rawLead = tableData?.leadText || "";
  const rawTrailing = tableData?.trailingText || "";

  const leadImages = useMemo(() => {
    // Search the full snippet for any markdown images so none are ever dropped
    const imgRegex = /!\[([\s\S]*?)\]\(([^)]+)\)/g;
    const list: { alt: string; src: string }[] = [];
    let m;
    while ((m = imgRegex.exec(snippet)) !== null) {
      const src = (m[2] || "").trim();
      const alt = (m[1] || "").replace(/\n/g, " ").trim();
      if (src && !list.some((img) => img.src === src)) {
        list.push({ alt, src });
      }
    }
    return list;
  }, [snippet]);

  const cleanLeadText = useMemo(() => {
    if (!rawLead) return "";
    return rawLead
      .replace(/!\[[\s\S]*?\]\([^)]+\)/g, "")
      .replace(/^[*-]\s+\*\*Image\*\*.*$/gim, "")
      .replace(/^>+\s*/gm, "")
      .trim();
  }, [rawLead]);

  const cleanTrailingText = useMemo(() => {
    if (!rawTrailing) return "";
    return rawTrailing
      .replace(/!\[[\s\S]*?\]\([^)]+\)/g, "")
      .replace(/^[*-]\s+\*\*Image\*\*.*$/gim, "")
      .replace(/^>+\s*/gm, "")
      .trim();
  }, [rawTrailing]);

  const effectiveData = useMemo(() => {
    if (tableData && tableData.headers.length > 0 && tableData.rows.length > 0) {
      return tableData;
    }

    // Fallback for spreadsheet snippets with varied delimiters or lines
    const lines = snippet.split("\n").map((l) => l.trim()).filter(Boolean);
    const fallbackRows: string[][] = [];
    for (const l of lines) {
      if (l.startsWith("### Sheet:")) continue;
      const clean = l.replace(/^[>*\-\s]+/, "").trim();
      if (!clean) continue;
      if (clean.includes("|")) {
        const cells = clean.split("|").map((c) => c.trim()).filter(Boolean);
        if (cells.length > 0) fallbackRows.push(cells);
      } else if (clean.length > 0 && !clean.startsWith("####")) {
        fallbackRows.push([clean]);
      }
    }
    if (fallbackRows.length === 0) return null;

    const maxCols = Math.max(...fallbackRows.map((r) => r.length));
    const normalized = fallbackRows.map((r) => [...r, ...Array(maxCols - r.length).fill("")]);
    return {
      sheetName,
      leadText: "",
      headers: Array.from({ length: maxCols }, (_, i) => {
        if (i === 0) return "STT / Chức năng";
        if (i === 1) return "Kịch bản / Mô tả";
        if (i === 2) return "Thao tác / Điều kiện";
        if (i === 3) return "Kết quả mong đợi";
        if (i === 4) return "Ngày / Ghi chú";
        if (i === 5) return "Trạng thái";
        return `Cột ${i + 1}`;
      }),
      rows: normalized,
      trailingText: "",
    };
  }, [tableData, snippet, sheetName]);

  if (!effectiveData || effectiveData.headers.length === 0 || effectiveData.rows.length === 0) {
    return (
      <div className="p-3 text-xs leading-relaxed text-on-surface whitespace-pre-wrap font-sans bg-surface-container-low rounded-lg">
        {cleanLeadText || cleanTrailingText || snippet}
      </div>
    );
  }

  const { headers, rows } = effectiveData;

  const handleCopyTSV = () => {
    const tsvContent = [
      headers.join("\t"),
      ...rows.map((r) => r.join("\t")),
    ].join("\n");
    navigator.clipboard.writeText(tsvContent);
    message.success(t("playground.copied_tsv", "Đã sao chép dạng bảng TSV (Dán vào Excel / Sheets)"));
  };

  return (
    <div className="space-y-2 text-xs">
      {/* Table Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1 border-b border-surface-container-high/60">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 font-semibold text-[10px] border border-emerald-600/20 shrink-0">
            <span className="material-symbols-outlined text-[13px]">table_chart</span>
            <span>
              {effectiveSheetName
                ? t("playground.sheet_label", { sheet: effectiveSheetName, defaultValue: `Sheet: ${effectiveSheetName}` })
                : (fileName?.endsWith(".xlsx") || fileName?.endsWith(".xls")
                  ? t("playground.excel_sheet", "Excel Sheet")
                  : t("playground.data_table", "Bảng dữ liệu"))}
            </span>
          </span>
          <span className="text-[10px] text-on-surface-variant font-mono">
            {t("playground.table_rows_cols", {
              rows: rows.length,
              cols: headers.length,
              defaultValue: `${rows.length} dòng · ${headers.length} cột`,
            })}
          </span>
        </div>

        {/* View Mode Toggle & Copy Button */}
        <div className="flex items-center gap-1">
          <div className="inline-flex rounded-md bg-surface-container-high p-0.5 text-[10px] font-semibold border border-outline-variant/30">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setViewMode("table");
              }}
              className={`px-1.5 py-0.5 rounded transition-all flex items-center gap-0.5 ${
                viewMode === "table"
                  ? "bg-surface-container-lowest text-primary font-bold shadow-2xs"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
              title={t("playground.view_mode_table_title", "Xem dạng Bảng tính (Spreadsheet Table)")}
            >
              <span className="material-symbols-outlined text-[12px]">grid_on</span>
              <span className="hidden sm:inline">{t("playground.view_mode_table", "Bảng")}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setViewMode("cards");
              }}
              className={`px-1.5 py-0.5 rounded transition-all flex items-center gap-0.5 ${
                viewMode === "cards"
                  ? "bg-surface-container-lowest text-primary font-bold shadow-2xs"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
              title={t("playground.view_mode_cards_title", "Xem dạng Thẻ bản ghi (Record Cards)")}
            >
              <span className="material-symbols-outlined text-[12px]">view_agenda</span>
              <span className="hidden sm:inline">{t("playground.view_mode_cards", "Thẻ")}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleCopyTSV();
            }}
            className="p-1 rounded text-on-surface-variant hover:text-primary hover:bg-surface-container-high transition-colors"
            title={t("playground.copy_tsv_title", "Sao chép dạng bảng (Dán trực tiếp vào Excel / Google Sheets)")}
          >
            <span className="material-symbols-outlined text-[14px]">content_paste</span>
          </button>
        </div>
      </div>

      {/* Optional Extracted Specification Images */}
      {leadImages.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 my-2">
          {leadImages.map((img, i) => (
            <div
              key={i}
              className="rounded-xl border border-outline-variant/30 bg-surface-container-low overflow-hidden shadow-2xs group"
            >
              <div className="relative p-1.5 flex items-center justify-center bg-black/5 dark:bg-white/5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img.src}
                  alt={img.alt || t("playground.spec_image_alt", "Hình ảnh đặc tả / sơ đồ đính kèm")}
                  className="max-h-48 w-auto max-w-full rounded-lg object-contain transition-transform group-hover:scale-[1.02]"
                  loading="lazy"
                />
              </div>
              {img.alt && (
                <div className="px-2.5 py-1 text-[10px] font-label-sm text-on-surface-variant border-t border-outline-variant/20 flex items-center justify-between bg-surface-container-high/40">
                  <span className="truncate">{img.alt}</span>
                  <a
                    href={img.src}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline flex items-center gap-0.5 shrink-0"
                    title={t("playground.view_full_image", "Xem ảnh gốc")}
                  >
                    <span className="material-symbols-outlined text-[12px]">open_in_new</span>
                  </a>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Optional Lead Text */}
      {cleanLeadText && (
        <p className="text-on-surface-variant text-[11px] leading-relaxed italic bg-surface-container-low/60 p-1.5 rounded">
          {cleanLeadText}
        </p>
      )}

      {/* Mode 1: Spreadsheet Table View */}
      {viewMode === "table" && (
        <div className="relative rounded-xl border border-outline-variant/30 bg-surface-container-lowest overflow-hidden shadow-2xs">
          <div className={`overflow-x-auto ${compact ? "max-h-60" : "max-h-[55vh]"} overflow-y-auto`}>
            <table className="min-w-full border-collapse text-xs">
              <thead className="bg-surface-container-high sticky top-0 z-10 border-b border-outline-variant/30 text-on-surface">
                <tr>
                  {headers.map((h, i) => (
                    <th
                      key={i}
                      className={`px-3 py-2 text-left font-bold tracking-tight text-on-surface border-r border-outline-variant/20 last:border-r-0 whitespace-nowrap bg-surface-container-high ${
                        i === 0 ? "w-28 min-w-[70px]" : "min-w-[160px]"
                      }`}
                    >
                      {h || `Cột ${i + 1}`}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/20">
                {rows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    className="hover:bg-amber-50/60 dark:hover:bg-amber-950/30 transition-colors even:bg-surface-container-low/40"
                  >
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-3 py-2 text-on-surface border-r border-outline-variant/20 last:border-r-0 align-top leading-relaxed break-words [overflow-wrap:anywhere] ${
                          cIdx === 0 ? "font-mono font-medium text-xs whitespace-nowrap" : "text-xs"
                        }`}
                      >
                        {renderFormattedCell(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Mode 2: Record Cards View (Perfect for Q&A and narrow sidebars) */}
      {viewMode === "cards" && (
        <div className={`space-y-2.5 ${compact ? "max-h-64" : "max-h-[55vh]"} overflow-y-auto pr-1`}>
          {rows.map((row, rIdx) => (
            <div
              key={rIdx}
              className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 shadow-2xs space-y-2 hover:border-amber-300 transition-colors"
            >
              <div className="flex items-center justify-between pb-1.5 border-b border-surface-container-high/60 text-xs">
                <span className="font-mono font-bold text-primary">
                  {t("playground.row_item_prefix", { index: rIdx + 1, defaultValue: `#Dòng ${rIdx + 1}` })}
                </span>
                {row[0] && renderFormattedCell(row[0])}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                {headers.map((h, cIdx) => {
                  const val = row[cIdx];
                  if (!val) return null;
                  return (
                    <div key={cIdx} className={cIdx >= 1 ? "sm:col-span-2" : ""}>
                      <span className="text-[11px] font-semibold text-on-surface-variant block uppercase tracking-wider">
                        {h}:
                      </span>
                      <div className="mt-0.5 text-on-surface leading-relaxed [overflow-wrap:anywhere]">
                        {renderFormattedCell(val)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Optional Trailing Text */}
      {cleanTrailingText && (
        <div className="mt-3 p-3 rounded-xl bg-surface-container-low border border-outline-variant/30 text-xs">
          <div className="flex items-center gap-1.5 text-on-surface-variant font-semibold text-[11px] mb-1">
            <span className="material-symbols-outlined text-[15px] text-primary">info</span>
            <span>{t("playground.additional_notes", "Ghi chú bổ sung / Thuyết minh")}</span>
          </div>
          <p className="text-on-surface leading-relaxed text-xs whitespace-pre-wrap font-sans [overflow-wrap:anywhere]">
            {cleanTrailingText}
          </p>
        </div>
      )}
    </div>
  );
}
