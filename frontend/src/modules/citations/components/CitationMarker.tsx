"use client";

import { Popover } from "antd";
import { useTranslation } from "react-i18next";
import { citationTitle, type NormalizedCitation } from "@/modules/citations/normalizeCitation";
import { describeCitation } from "@/modules/citations/registry";
import { citationLocatorLabel } from "@/modules/citations/hooks/useSourceFileActions";

interface CitationMarkerProps {
  marker: number;
  selected: boolean;
  onSelect: (marker: number) => void;
  /** Resolved citation for this marker; `null` while sources are still streaming. */
  citation?: NormalizedCitation | null;
}

const SNIPPET_PREVIEW_CHARS = 220;

function plainSnippet(snippet: string): string {
  const flat = snippet
    .replace(/[#*_`>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > SNIPPET_PREVIEW_CHARS ? `${flat.slice(0, SNIPPET_PREVIEW_CHARS)}…` : flat;
}

/** Interactive deep-linking `[n]` button rendered inside assistant answers, with a hover preview. */
export function CitationMarker({ marker, selected, onSelect, citation }: CitationMarkerProps) {
  const { t } = useTranslation();
  const title = citation ? citationTitle(citation) : null;

  const button = (
    <button
      type="button"
      data-testid={`citation-marker-${marker}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect(marker);
      }}
      className={`relative -top-[0.35em] inline-flex items-center justify-center min-w-[1.25rem] h-[1.15rem] px-1 mx-[1px] rounded-md text-[10px] leading-none font-semibold tabular-nums transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        selected
          ? "bg-tertiary-fixed text-on-tertiary-fixed ring-1 ring-tertiary"
          : "bg-tertiary-fixed/45 text-on-tertiary-fixed hover:bg-tertiary-fixed"
      }`}
      aria-label={
        title
          ? `[${marker}] ${title}`
          : t("citations.markerTooltip", { marker, defaultValue: `Xem tài liệu trích dẫn [${marker}]` })
      }
      aria-pressed={selected}
    >
      {marker}
    </button>
  );

  if (!citation) return button;

  const { icon, label } = describeCitation(citation, t);
  const locator = citationLocatorLabel(citation, t);
  const snippet = plainSnippet(citation.snippet || "");

  const content = (
    <div className="w-72 max-w-[80vw] space-y-2" data-testid={`citation-marker-preview-${marker}`}>
      <div className="flex items-start gap-2">
        <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined text-[16px]">{icon}</span>
        </div>
        <div className="min-w-0">
          <p className="font-label-md text-xs font-bold text-on-surface line-clamp-2 break-words">
            {title ?? t("citations.untitledDocument", "Untitled document")}
          </p>
          <p className="font-code-sm text-[10px] text-on-surface-variant truncate">
            {locator ?? label}
            {typeof citation.score === "number" && citation.score > 0 && (
              <>
                {" · "}
                {t("citations.score", { score: Math.round(citation.score * 100) })}
              </>
            )}
          </p>
        </div>
      </div>
      {snippet && (
        <p className="text-[11px] leading-relaxed text-on-surface-variant border-l-2 border-tertiary pl-2 line-clamp-4 break-words">
          {snippet}
        </p>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onSelect(marker);
        }}
        className="w-full inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/15 text-[11px] font-semibold transition-colors cursor-pointer"
      >
        <span className="material-symbols-outlined text-[14px]">plagiarism</span>
        <span>{t("citations.viewInInspector", "Xem trong khung nguồn")}</span>
      </button>
    </div>
  );

  return (
    <Popover content={content} trigger={["hover", "focus"]} mouseEnterDelay={0.25} placement="top" arrow={false}>
      {button}
    </Popover>
  );
}
