"use client";

import { useTranslation } from "react-i18next";

interface CitationMarkerProps {
  marker: number;
  selected: boolean;
  onSelect: (marker: number) => void;
}

/** Inline `[n]` button rendered inside assistant answers. */
export function CitationMarker({ marker, selected, onSelect }: CitationMarkerProps) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect(marker);
      }}
      className={`inline-flex items-center justify-center font-mono text-[11px] px-1.5 py-0.2 mx-0.5 rounded transition-all cursor-pointer shadow-2xs ${
        selected
          ? "bg-amber-400 text-amber-950 ring-2 ring-amber-500 scale-105 shadow-xs font-black"
          : "bg-amber-200 hover:bg-amber-300 text-amber-950 border border-amber-400/90 font-bold"
      }`}
      title={t("citations.markerTooltip", { marker, defaultValue: "View cited source [{{marker}}]" })}
      aria-pressed={selected}
    >
      [{marker}]
    </button>
  );
}
