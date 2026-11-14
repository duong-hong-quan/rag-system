"use client";

import { useTranslation } from "react-i18next";

export function ConfidenceBadge({ confidence }: { confidence: number }) {
  const { t } = useTranslation();
  const pct = Math.round(confidence * 100);

  const toneClass =
    confidence >= 0.7
      ? "bg-secondary-container/30 text-secondary border-secondary/30"
      : confidence >= 0.4
        ? "bg-tertiary-fixed/40 text-tertiary border-tertiary/30"
        : "bg-error-container/50 text-error border-error/30";

  return (
    <span
      data-testid="confidence-badge"
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-code-sm text-[10px] font-semibold whitespace-nowrap ${toneClass}`}
    >
      <span className="material-symbols-outlined text-[12px]">verified</span>
      <span>
        {t("playground.confidence_badge", {
          score: pct,
          defaultValue: `Độ tin cậy ${pct}%`,
        })}
      </span>
    </span>
  );
}
