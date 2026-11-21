"use client";

import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import { splitByPhrases } from "@/modules/citations/highlight";

interface SnippetMarkdownProps {
  snippet: string;
  /** "compact" for inspector cards, "full" for the preview modal. */
  size?: "compact" | "full";
  /** Phrases shared with the citing answer sentence; rendered as highlights. */
  highlightTerms?: string[];
}

/** Flattens stray HTML (e.g. CKEditor ticket bodies) into plain text lines. */
function stripHtml(raw: string): string {
  if (!/<\/?[a-z][^>]*>/i.test(raw)) return raw;
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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

/** Collapses spaced-out character strings like "D o a n h  t h u" or "V ấ n  đ ề" into "Doanh thu" / "Vấn đề". */
function fixCharacterSpacedText(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      if (!/[a-zA-ZÀ-ỹ0-9]\s+[a-zA-ZÀ-ỹ0-9]\s+[a-zA-ZÀ-ỹ0-9]/.test(line)) {
        return line;
      }
      const chunks = line.split(/\s{2,}/);
      if (chunks.length > 1) {
        return chunks
          .map((chunk) => {
            const trimmed = chunk.trim();
            if (/^([a-zA-ZÀ-ỹ0-9]\s+)+[a-zA-ZÀ-ỹ0-9]$/.test(trimmed)) {
              return trimmed.replace(/\s+/g, "");
            }
            return chunk;
          })
          .join(" ");
      }
      return line.replace(/\b([a-zA-ZÀ-ỹ0-9])\s+(?=[a-zA-ZÀ-ỹ0-9]\b)/g, "$1");
    })
    .join("\n");
}

/** Replaces fake "Cột N" / "Column N" headers in markdown table strings with true Excel column letters,
 *  and removes completely empty rows. */
function sanitizeMarkdownTables(raw: string): string {
  const lines = raw.split("\n");
  const result: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      const cells = trimmed.split("|").slice(1, -1).map((c) => c.trim());
      // Skip completely blank rows
      if (cells.length > 0 && cells.every((c) => !c || c === "-")) {
        continue;
      }
      // Replace Cột N / Column N with real Excel column letter (e.g. Cột 2 -> B, Cột 3 -> C)
      if (/\|\s*(?:cột|column)\s*\d+\s*\|/i.test(trimmed)) {
        const replacedLine = trimmed.replace(
          /(?:cột|column)\s*(\d+)/gi,
          (_, num) => columnLetter(parseInt(num, 10))
        );
        result.push(replacedLine);
        continue;
      }
    }
    result.push(line);
  }
  return result.join("\n");
}

/** Inserts a GFM separator row after the first pipe-delimited line if missing,
 *  so ReactMarkdown renders it as a proper table instead of plain text. */
function insertTableSeparators(raw: string): string {
  const lines = raw.split("\n");
  const result: string[] = [];
  let i = 0;
  let inTable = false;
  while (i < lines.length) {
    const line = lines[i];
    if (line === undefined) {
      i++;
      continue;
    }
    const trimmed = line.trim();
    // Check if this line is a pipe-delimited row with 2+ columns
    const pipeCount = (trimmed.match(/\|/g) || []).length;
    const isSeparator = /^\|?(\s*:?-+:?\s*\|)+\s*$/.test(trimmed);
    const isTableRow = pipeCount >= 2 && !isSeparator;

    if (!isTableRow && !isSeparator) {
      inTable = false;
    } else if (isSeparator) {
      inTable = true;
    }

    if (!inTable && isTableRow && i + 1 < lines.length) {
      const nextLine = lines[i + 1]?.trim() || "";
      const nextIsSeparator = /^\|?(\s*:?-+:?\s*\|)+\s*$/.test(nextLine);
      const nextIsTableRow = (nextLine.match(/\|/g) || []).length >= 2;

      // If next line is also a table row but there's no separator between them,
      // this first line is likely a header - insert separator
      if (!nextIsSeparator && nextIsTableRow) {
        // Count columns from the current line
        const cols = trimmed.split("|").filter((_, idx, arr) => {
          // Skip empty first/last from leading/trailing pipes
          if (idx === 0 && trimmed.startsWith("|")) return false;
          if (idx === arr.length - 1 && trimmed.endsWith("|")) return false;
          return true;
        });
        const colCount = Math.max(cols.length, 2);
        result.push(line);
        result.push("| " + Array(colCount).fill("---").join(" | ") + " |");
        inTable = true;
        i++;
        continue;
      }
    }
    result.push(line);
    i++;
  }
  return result.join("\n");
}


/** Highlights ticket numbers (#31444) so they stand out in excerpts. */
function highlightPhrases(text: string, phrases: string[]): ReactNode {
  const parts = splitByPhrases(text, phrases);
  if (!parts) return text;
  return parts.map((part, i) =>
    part.hit ? (
      <mark
        key={i}
        data-testid="snippet-highlight"
        className="bg-tertiary-fixed/70 text-on-tertiary-fixed rounded-sm px-0.5 -mx-0.5"
      >
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

function highlightTickets(node: ReactNode, phrases: string[] = []): ReactNode {
  if (typeof node === "string") {
    const parts = node.split(/(#\d+)/g);
    if (parts.length === 1) return highlightPhrases(node, phrases);
    return parts.map((part, i) =>
      /^#\d+$/.test(part) ? (
        <span key={i} className="px-1 mx-0.5 rounded bg-primary/10 text-primary font-code-sm font-semibold">
          {part}
        </span>
      ) : (
        <span key={i}>{highlightPhrases(part, phrases)}</span>
      ),
    );
  }
  if (Array.isArray(node)) return node.map((child, i) => <span key={i}>{highlightTickets(child, phrases)}</span>);
  return node;
}

/** Removes redundant page markers and deduplicates consecutive duplicate lines */
function cleanSnippetText(raw: string): string {
  // Strip redundant leading [Page X] if at start of snippet
  let cleaned = raw.replace(/^\[Page\s+\d+\]\s*\n*/i, "");
  // Fix spaced-out characters
  cleaned = fixCharacterSpacedText(cleaned);
  // Deduplicate consecutive duplicate lines
  const lines = cleaned.split("\n");
  const deduped: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i]?.trim();
    const prev = deduped.length > 0 ? deduped[deduped.length - 1]?.trim() : null;
    if (cur && prev && cur === prev) {
      continue;
    }
    deduped.push(lines[i] ?? "");
  }
  return deduped.join("\n");
}

/** Markdown rendering of a free-text citation snippet (no layout heuristics). */
export function SnippetMarkdown({ snippet, size = "compact", highlightTerms = [] }: SnippetMarkdownProps) {
  const { t } = useTranslation();
  const compact = size === "compact";
  const text = compact ? "text-xs" : "text-sm";
  const cleaned = cleanSnippetText(insertTableSeparators(sanitizeMarkdownTables(stripHtml(snippet || ""))));

  return (
    <div
      className={`prose max-w-none dark:prose-invert font-sans break-words [overflow-wrap:anywhere] text-on-surface ${
        compact ? "prose-xs text-xs max-h-56 overflow-y-auto pr-1" : "prose-sm text-sm"
      }`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className={`${text} font-bold text-primary mt-1.5 mb-1 pb-0.5 border-b border-outline-variant/30`}>
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className={`${text} font-bold text-primary mt-1.5 mb-1 pb-0.5 border-b border-outline-variant/30`}>
              {children}
            </h2>
          ),
          h3: ({ children }) => <h3 className="text-xs font-semibold text-on-surface mt-1 mb-0.5">{children}</h3>,
          p: ({ children }) => (
            <p className={`my-1 ${text} text-on-surface leading-relaxed whitespace-pre-wrap`}>
              {highlightTickets(children, highlightTerms)}
            </p>
          ),
          ul: ({ children }) => <ul className={`list-disc pl-4 space-y-0.5 my-1 ${text}`}>{children}</ul>,
          ol: ({ children }) => <ol className={`list-decimal pl-4 space-y-0.5 my-1 ${text}`}>{children}</ol>,
          li: ({ children }) => (
            <li className={`${text} text-on-surface leading-normal`}>{highlightTickets(children, highlightTerms)}</li>
          ),
          strong: ({ children }) => (
            <strong className="font-semibold text-on-surface">{highlightTickets(children, highlightTerms)}</strong>
          ),
          img: ({ src, alt }) => (
            <span className="block my-2 overflow-hidden rounded-xl border border-outline-variant/30 bg-surface-container-low">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={typeof src === "string" ? src : undefined}
                alt={alt || t("playground.spec_image_alt", "Hình ảnh đặc tả / sơ đồ đính kèm")}
                className={`${compact ? "max-h-48" : "max-h-96"} w-auto max-w-full mx-auto object-contain`}
                loading="lazy"
              />
            </span>
          ),
          table: ({ children }) => (
            <div className="my-1.5 overflow-x-auto rounded-lg border border-outline-variant/30 bg-surface-container-lowest">
              <table className={`min-w-full w-max table-auto ${compact ? "text-[11px]" : "text-xs"} border-collapse`}>
                {children}
              </table>
            </div>
          ),
          tr: ({ children }) => (
            <tr className="border-b border-outline-variant/20 hover:bg-surface-container-high/40 transition-colors">
              {children}
            </tr>
          ),
          th: ({ children }) => {
            const textStr = String(children || "").trim();
            const match = /^(?:cột|column)\s*(\d+)$/i.exec(textStr);
            const displayHeader = match && match[1] ? columnLetter(parseInt(match[1], 10)) : children;
            return (
              <th className="bg-surface-container-low px-3 py-1.5 text-left font-semibold border-b border-outline-variant/30 text-on-surface whitespace-nowrap min-w-[5.5rem] sm:min-w-[7rem] max-w-[20rem]">
                {displayHeader}
              </th>
            );
          },
          td: ({ children }) => (
            <td className="px-3 py-1.5 border-b border-outline-variant/20 whitespace-pre-wrap min-w-[6.5rem] max-w-[22rem] align-top">
              {highlightTickets(children, highlightTerms)}
            </td>
          ),
        }}
      >
        {cleaned}
      </ReactMarkdown>
    </div>
  );
}
