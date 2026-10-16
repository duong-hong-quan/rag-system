"use client";

import { useTranslation } from "react-i18next";

interface CitationMarkerProps {
  marker: number;
  selected: boolean;
  onSelect: (marker: number) => void;
  documentTitle?: string | null;
  pageNumber?: number | null;
  isExcel?: boolean;
}

/** Interactive deep-linking `[n]` button rendered inside assistant answers. */
export function CitationMarker({
  marker,
  selected,
  onSelect,
  documentTitle,
  pageNumber,
  isExcel,
}: CitationMarkerProps) {
  const { t } = useTranslation();

  const tooltip = documentTitle
    ? `[${marker}] ${documentTitle}${pageNumber ? ` · ${t("citations.page_short", { defaultValue: `Tr.${pageNumber}` })}` : ""}${isExcel ? " (Excel ➔ PDF)" : ""}`
    : t("citations.markerTooltip", { marker, defaultValue: `Xem tài liệu trích dẫn [${marker}]` });

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect(marker);
      }}
      className={`inline-flex items-center justify-center font-mono text-[11px] px-1.5 py-0.2 mx-0.5 rounded transition-all cursor-pointer shadow-2xs select-none ${
        selected
          ? "bg-amber-400 text-amber-950 ring-2 ring-amber-500 ring-offset-1 scale-110 shadow-md font-black animate-pulse"
          : "bg-amber-200/90 hover:bg-amber-300 text-amber-950 border border-amber-400/90 font-bold hover:scale-105"
      }`}
      title={tooltip}
      aria-pressed={selected}
    >
      [{marker}]
    </button>
  );
}
