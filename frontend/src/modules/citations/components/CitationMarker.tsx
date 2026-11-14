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

  const pageLabel = pageNumber
    ? ` · ${t("citations.page_short", { page: pageNumber, defaultValue: `Tr.${pageNumber}` })}`
    : "";
  const excelSuffix = isExcel ? ` (${t("citations.excelBadgeShort", "Excel")})` : "";
  const tooltip = documentTitle
    ? `[${marker}] ${documentTitle}${pageLabel}${excelSuffix}`
    : t("citations.markerTooltip", { marker, defaultValue: `Xem tài liệu trích dẫn [${marker}]` });

  return (
    <button
      type="button"
      data-testid={`citation-marker-${marker}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect(marker);
      }}
      className={`inline-flex items-center justify-center font-mono text-[11px] px-1.5 py-0.2 mx-0.5 rounded transition-all cursor-pointer shadow-2xs select-none ${
        selected
          ? "bg-tertiary-fixed text-on-tertiary-fixed ring-2 ring-tertiary ring-offset-1 scale-105 shadow-md font-black"
          : "bg-tertiary-fixed/85 hover:bg-tertiary-fixed text-on-tertiary-fixed border border-tertiary/50 font-bold hover:scale-105"
      }`}
      title={tooltip}
      aria-pressed={selected}
    >
      [{marker}]
    </button>
  );
}
