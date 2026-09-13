"use client";

import { useState } from "react";
import { Button, Tooltip, Input, message as antdMessage } from "antd";
import {
  CopyOutlined,
  CheckOutlined,
  LikeOutlined,
  LikeFilled,
  DislikeOutlined,
  DislikeFilled,
  FileMarkdownOutlined,
  CodeOutlined,
  SendOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import type { ExportFormat, QueryResponse } from "@/types/api";
import { submitFeedback } from "@/lib/api/queryApi";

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
        `# Câu hỏi\n${query}\n`,
        `# Trả lời\n${response.answer}\n`,
        "# Nguồn tham khảo",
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
    <div className="space-y-2 border-t border-gray-100 pt-3 mt-4">
      <div className="flex items-center justify-between text-xs text-gray-500">
        <div className="flex items-center gap-1">
          {/* Copy Button */}
          <Tooltip title={t("chat.copy")}>
            <Button
              type="text"
              size="small"
              icon={copied ? <CheckOutlined className="text-green-500" /> : <CopyOutlined />}
              onClick={handleCopy}
              className="text-gray-500 hover:text-blue-600"
            >
              {copied ? t("chat.copied") : t("chat.copy")}
            </Button>
          </Tooltip>

          <div className="h-3 w-[1px] bg-gray-200 mx-1" />

          {/* Feedback Buttons */}
          {submitted ? (
            <span className="text-xs text-green-600 font-medium px-1">
              {t("chat.feedback_thanks")}
            </span>
          ) : (
            <div className="flex items-center gap-0.5">
              <Button
                type="text"
                size="small"
                icon={feedback === "accept" ? <LikeFilled className="text-blue-600" /> : <LikeOutlined />}
                onClick={() => handleFeedback("accept")}
                className="text-gray-500 hover:text-blue-600"
              />
              <Button
                type="text"
                size="small"
                icon={feedback === "reject" ? <DislikeFilled className="text-red-500" /> : <DislikeOutlined />}
                onClick={() => handleFeedback("reject")}
                className="text-gray-500 hover:text-red-500"
              />
            </div>
          )}
        </div>

        {/* Export Buttons */}
        <div className="flex items-center gap-1">
          <Button
            size="small"
            icon={<FileMarkdownOutlined />}
            onClick={() => handleExport("markdown")}
            className="text-xs"
          >
            {t("chat.export_md")}
          </Button>
          <Button
            size="small"
            icon={<CodeOutlined />}
            onClick={() => handleExport("json")}
            className="text-xs"
          >
            {t("chat.export_json")}
          </Button>
        </div>
      </div>

      {/* Expandable Comment Box */}
      {showComment && (
        <div className="flex gap-2 pt-2 animate-fadeIn">
          <Input
            size="small"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={t("chat.dislike_placeholder")}
            className="flex-1"
          />
          <Button
            type="primary"
            size="small"
            icon={<SendOutlined />}
            onClick={handleCommentSubmit}
            className="bg-blue-600"
          >
            {t("chat.dislike_submit")}
          </Button>
        </div>
      )}
    </div>
  );
}

