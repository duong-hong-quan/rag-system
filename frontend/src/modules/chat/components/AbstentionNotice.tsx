"use client";

import { useTranslation } from "react-i18next";

/**
 * Distinct Material Design 3 visual state for a guardrail abstain — deliberately
 * styled as a calm informational notice rather than an error, since abstaining
 * when corpus evidence is insufficient is safe, expected RAG behavior.
 */
export function AbstentionNotice({ message }: { message: string }) {
  const { t } = useTranslation();

  return (
    <div
      data-testid="abstention-notice"
      className="rounded-xl border border-outline-variant/30 bg-surface-container-low p-3.5 space-y-1.5 text-on-surface"
    >
      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold">
        <span className="material-symbols-outlined text-[15px]">policy</span>
        <span>{t("playground.abstention_badge", "Từ chối trả lời có căn cứ")}</span>
      </div>
      <p className="text-sm text-on-surface leading-relaxed">{message}</p>
      <p className="text-xs text-on-surface-variant leading-relaxed">
        {t(
          "playground.abstention_hint",
          "Guardrail an toàn: Kho tài liệu dự án hiện tại chưa có bằng chứng đủ độ tin cậy để suy luận câu trả lời."
        )}
      </p>
    </div>
  );
}
