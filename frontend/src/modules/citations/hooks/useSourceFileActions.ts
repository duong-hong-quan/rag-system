"use client";

import { useCallback, useState } from "react";
import { App } from "antd";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { getVersionUrl } from "@/modules/projects/api/documentApi";
import { isExcelCitation, type NormalizedCitation } from "@/modules/citations/normalizeCitation";

/**
 * Shared "open original" / "download original" actions for a cited source.
 *
 * The new tab is opened synchronously inside the click handler and only then
 * pointed at the signed URL, so browsers do not treat it as an unsolicited
 * popup (the user-activation window is lost after an `await`).
 */
export function useSourceFileActions() {
  const { message } = App.useApp();
  const { t } = useTranslation();
  const [opening, setOpening] = useState(false);

  const openOriginal = useCallback(
    async (c: NormalizedCitation) => {
      const { document_id: documentId, version_id: versionId } = c.document;
      if (!documentId || !versionId) return;
      const win = typeof window !== "undefined" ? window.open("", "_blank") : null;
      if (win) win.opener = null;
      setOpening(true);
      try {
        const { url } = await getVersionUrl(
          documentId,
          versionId,
          "inline",
          isExcelCitation(c) ? "pdf" : undefined,
        );
        if (!url) throw new Error("empty url");
        if (win) win.location.href = url;
        else window.open(url, "_blank", "noopener,noreferrer");
      } catch {
        win?.close();
        message.error(t("citations.openOriginalFailed", "Không thể mở tài liệu gốc"));
      } finally {
        setOpening(false);
      }
    },
    [message, t],
  );

  const downloadOriginal = useCallback(
    async (c: NormalizedCitation) => {
      const { document_id: documentId, version_id: versionId } = c.document;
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
    },
    [message, t],
  );

  return { opening, openOriginal, downloadOriginal };
}

/** Human-readable locator label ("p.3", sheet name, …) for compact chips. */
export function citationLocatorLabel(
  c: NormalizedCitation,
  t: TFunction,
): string | null {
  if (c.locator.kind === "page") {
    return t("citations.page_short", {
      page: c.locator.page_start,
      defaultValue: `Tr.${c.locator.page_start}`,
    });
  }
  if (c.locator.kind === "sheet") return c.locator.sheet || null;
  if (isExcelCitation(c)) return t("citations.excelBadgeShort", "Excel");
  return null;
}

/** Groups citations by source document, preserving first-appearance order. */
export function groupCitationsByDocument(
  citations: NormalizedCitation[],
): { key: string; items: NormalizedCitation[] }[] {
  const groups = new Map<string, NormalizedCitation[]>();
  for (const c of citations) {
    const key =
      c.document.version_id ?? c.document.document_id ?? c.document.title ?? c.document.file_name ?? c.passage_id;
    const list = groups.get(key);
    if (list) list.push(c);
    else groups.set(key, [c]);
  }
  return Array.from(groups, ([key, items]) => ({ key, items }));
}

/**
 * Collapses citations that point at the same passage (or the same document location)
 * into one entry. Returns the unique list plus an alias map `marker -> canonical marker`
 * so inline markers of dropped duplicates still resolve.
 */
export function dedupeCitations(citations: NormalizedCitation[]): {
  unique: NormalizedCitation[];
  alias: Map<number, number>;
} {
  const byKey = new Map<string, NormalizedCitation>();
  const alias = new Map<number, number>();
  const unique: NormalizedCitation[] = [];
  for (const c of citations) {
    const docKey = c.document.version_id ?? c.document.document_id ?? c.document.title ?? "";
    const key = c.passage_id
      ? `p:${c.passage_id}`
      : `l:${docKey}|${JSON.stringify(c.locator)}|${(c.snippet || "").slice(0, 120)}`;
    const existing = byKey.get(key);
    if (existing) {
      alias.set(c.marker_index, existing.marker_index);
      continue;
    }
    byKey.set(key, c);
    alias.set(c.marker_index, c.marker_index);
    unique.push(c);
  }
  return { unique, alias };
}

/**
 * Orders citations by the first time their marker appears in the answer text. Citations the
 * answer never references (retrieved but unused) go last; `citedCount` tells how many lead.
 */
export function orderCitationsByAnswer(
  citations: NormalizedCitation[],
  content: string | null | undefined,
  alias: Map<number, number>,
): { ordered: NormalizedCitation[]; citedCount: number } {
  const firstSeen = new Map<number, number>();
  const text = (content ?? "").replace(/```[\s\S]*?```|`[^`\n]+`/g, " ");
  for (const m of text.matchAll(/\[[#^]?(\d+(?:\s*,\s*[#^]?\d+)*)\]/g)) {
    for (const n of (m[1] ?? "").match(/\d+/g) ?? []) {
      const canonical = alias.get(Number(n)) ?? Number(n);
      if (!firstSeen.has(canonical)) firstSeen.set(canonical, firstSeen.size);
    }
  }
  const cited = citations
    .filter((c) => firstSeen.has(c.marker_index))
    .sort((a, b) => firstSeen.get(a.marker_index)! - firstSeen.get(b.marker_index)!);
  const uncited = citations.filter((c) => !firstSeen.has(c.marker_index));
  return { ordered: [...cited, ...uncited], citedCount: cited.length };
}
