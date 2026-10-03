/** Href prefix used to turn `[n]` markers into custom-rendered markdown links. */
export const CITATION_HREF_PREFIX = "#citation-";

/** Returns the marker number of a citation link href, or null for normal links. */
export function parseCitationHref(href: string | null | undefined): number | null {
  if (!href || !href.startsWith(CITATION_HREF_PREFIX)) return null;
  const marker = Number.parseInt(href.slice(CITATION_HREF_PREFIX.length), 10);
  return Number.isFinite(marker) ? marker : null;
}

/**
 * Preprocesses an assistant answer so citation markers become markdown links
 * (`[n]` -> `[[n]](#citation-n)`) that the message renderer swaps for
 * interactive CitationMarker buttons. The backend normalises markers to
 * `[n]` / `[n, m]`, but `[#n]` and `[^n]` are still tolerated.
 */
export function prepareAnswerMarkdown(content: string): string {
  if (!content) return "";
  let text = content.replace(/\\\[/g, "[").replace(/\\\]/g, "]");
  // Variant markers: [#3] / [^3] -> [3]; also inside groups: [#1, #2] -> [1, 2]
  text = text.replace(/\[([#^]?\d+(?:\s*,\s*[#^]?\d+)*)\]/g, (_m, inner: string) => `[${inner.replace(/[#^]/g, "")}]`);
  // Grouped citations: [3, 13] -> [3], [13]
  text = text.replace(/\[(\d+)(?:\s*,\s*(\d+))+\]/g, (m) =>
    m
      .slice(1, -1)
      .split(",")
      .map((n) => `[${n.trim()}]`)
      .join(", "),
  );

  // Ensure markers at line start do not break markdown tokens (#, -, *, 1., |)
  const sanitized = text
    .replace(/^((?:\[\d+\]\s*)+)(#+\s+.*)$/gm, "$2 $1")
    .replace(/^((?:\[\d+\]\s*)+)([-*+]\s+.*)$/gm, "$2 $1")
    .replace(/^((?:\[\d+\]\s*)+)(\d+\.\s+.*)$/gm, "$2 $1")
    .replace(/^((?:\[\d+\]\s*)+)(\|.*)$/gm, "$2 $1");

  // Do not touch markers that already are link texts, e.g. "[1](http://...)".
  return sanitized.replace(/\[(\d+)\](?!\()/g, `[[$1]](${CITATION_HREF_PREFIX}$1)`);
}
