"use client";

import { useState } from "react";
import { Tooltip, Input, message as antdMessage } from "antd";
import { useTranslation } from "react-i18next";
import type { ExportFormat, QueryResponse } from "@/modules/shared/types/api";
import { submitFeedback } from "@/modules/chat/api/queryApi";

interface MessageActionsProps {
  response: QueryResponse;
  query: string;
}

export function MessageActions({ response, query }: MessageActionsProps) {
  const { t } = useTranslation();
  const [feedback, setFeedback] = useState<"accept" | "reject" | null>(null);
  const [showComment, setShowComment] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [copied, setCopied] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleFeedback = async (verdict: "accept" | "reject") => {
    setFeedback(verdict);
    if (verdict === "reject") {
      setShowComment(true);
    } else {
      await submitFeedback({ query_id: response.query_id, verdict: "accept" });
      setSubmitted(true);
      setShowComment(false);
      antdMessage.success(t("chat.feedback_thanks"));
    }
  };

  const handleCommentSubmit = async () => {
    if (!feedback) return;
    await submitFeedback({
      query_id: response.query_id,
      verdict: feedback,
      comment: commentText || undefined,
    });
    setSubmitted(true);
    setShowComment(false);
    antdMessage.success(t("chat.feedback_thanks"));
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(response.answer);
    setCopied(true);
    antdMessage.success(t("chat.copied"));
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExport = (format: ExportFormat) => {
    let content = "";
    if (format === "json") {
      content = JSON.stringify(
        { query, answer: response.answer, citations: response.citations },
        null,
        2
      );
    } else {
      const lines = [
        `# ${t("chat.export_heading_query", "Câu hỏi")}\n${query}\n`,
        `# ${t("chat.export_heading_answer", "Trả lời")}\n${response.answer}\n`,
        `# ${t("chat.export_heading_sources", "Nguồn tham khảo")}`,
        ...response.citations.map((c) => `[${c.marker_index}] ${c.snippet} (doc: ${c.document_id})`),
      ];
      content = lines.join("\n");
    }

    const blob = new Blob([content], {
      type: format === "json" ? "application/json" : "text/markdown",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `answer-${response.query_id.slice(0, 8)}.${format === "json" ? "json" : "md"}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-2 border-t border-outline-variant/20 pt-3 mt-4">
      <div className="flex items-center justify-between text-xs text-on-surface-variant flex-wrap gap-2">
        <div className="flex items-center gap-1">
          <Tooltip title={t("chat.copy")}>
            <button
              type="button"
              onClick={handleCopy}
              className="px-2 py-1 rounded-lg hover:bg-surface-container-high text-on-surface-variant hover:text-primary inline-flex items-center gap-1 transition-colors"
            >
              <span
                className={`material-symbols-outlined text-[15px] ${
                  copied ? "text-secondary" : ""
                }`}
              >
                {copied ? "check" : "content_copy"}
              </span>
              <span>{copied ? t("chat.copied") : t("chat.copy")}</span>
            </button>
          </Tooltip>

          <div className="h-3 w-[1px] bg-outline-variant/30 mx-1" />

          {submitted ? (
            <span className="text-xs text-secondary font-medium px-1">
              {t("chat.feedback_thanks")}
            </span>
          ) : (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => handleFeedback("accept")}
                className={`p-1 rounded-lg hover:bg-surface-container-high transition-colors ${
                  feedback === "accept" ? "text-primary" : "text-on-surface-variant"
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">thumb_up</span>
              </button>
              <button
                type="button"
                onClick={() => handleFeedback("reject")}
                className={`p-1 rounded-lg hover:bg-surface-container-high transition-colors ${
                  feedback === "reject" ? "text-error" : "text-on-surface-variant"
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">thumb_down</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleExport("markdown")}
            className="px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container-high border border-outline-variant/30 text-on-surface text-xs inline-flex items-center gap-1 transition-colors"
          >
            <span className="material-symbols-outlined text-[14px]">markdown</span>
            <span>{t("chat.export_md")}</span>
          </button>
          <button
            type="button"
            onClick={() => handleExport("json")}
            className="px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container-high border border-outline-variant/30 text-on-surface text-xs inline-flex items-center gap-1 transition-colors"
          >
            <span className="material-symbols-outlined text-[14px]">data_object</span>
            <span>{t("chat.export_json")}</span>
          </button>
        </div>
      </div>

      {showComment && (
        <div className="flex gap-2 pt-2 animate-fadeIn">
          <Input
            size="small"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={t("chat.dislike_placeholder")}
            className="flex-1"
          />
          <button
            type="button"
            onClick={handleCommentSubmit}
            className="px-3 py-1 rounded-lg bg-primary text-on-primary text-xs font-semibold inline-flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[14px]">send</span>
            <span>{t("chat.dislike_submit")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
