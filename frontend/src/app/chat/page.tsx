"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { Modal, message } from "antd";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AppShell } from "@/modules/shared/components/AppShell";
import { useConversations } from "@/modules/conversations/hooks/useConversations";
import { useChatQuery } from "@/modules/chat/hooks/useChatQuery";
import { submitFeedback } from "@/modules/chat/api/queryApi";
import { useTranslation } from "react-i18next";
import type { Citation, ConversationItem } from "@/modules/shared/types/api";
import { TabularSnippetViewer, parseTabularData, isTabularCitation } from "@/modules/chat/components/TabularSnippetViewer";

import { useProjects } from "@/modules/projects/hooks/useProjects";

function formatCitationLabel(fileName?: string | null, markerIndex?: number): string {
  if (!fileName) return `[#${markerIndex ?? 1}]`;
  const name = fileName.replace(/\.[^/.]+$/, "");
  const short = name.length > 20 ? name.slice(0, 18) + "…" : name;
  return `[#${markerIndex ?? 1}] ${short}`;
}

function getFileIcon(fileName?: string | null): { icon: string; color: string } {
  if (!fileName) return { icon: "description", color: "text-primary" };
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return { icon: "picture_as_pdf", color: "text-error" };
  if (ext === "docx" || ext === "doc") return { icon: "article", color: "text-primary" };
  if (ext === "xlsx" || ext === "xls" || ext === "csv") return { icon: "table_chart", color: "text-emerald-600 dark:text-emerald-400" };
  return { icon: "description", color: "text-primary" };
}

// Preprocesses assistant answer so citation markers [1], [4], [13] become yellow-highlighted interactive buttons
function prepareAnswerMarkdown(content: string): string {
  if (!content) return "";
  let text = content.replace(/\\\[/g, "[").replace(/\\\]/g, "]");
  // Handle grouped citations like [3, 13] -> [3], [13]
  text = text.replace(/\[(\d+)(?:\s*,\s*(\d+))+\]/g, (m) => {
    return m
      .slice(1, -1)
      .split(",")
      .map((n) => `[${n.trim()}]`)
      .join(", ");
  });
  // Handle hash citations [#3] -> [3]
  text = text.replace(/\[#(\d+)\]/g, "[$1]");

  // Ensure citation markers at beginning of line do not disrupt markdown tokens (#, -, *, 1., |)
  const sanitized = text
    .replace(/^((?:\[\d+\]\s*)+)(#+\s+.*)$/gm, "$2 $1")
    .replace(/^((?:\[\d+\]\s*)+)([-*+]\s+.*)$/gm, "$2 $1")
    .replace(/^((?:\[\d+\]\s*)+)(\d+\.\s+.*)$/gm, "$2 $1")
    .replace(/^((?:\[\d+\]\s*)+)(\|.*)$/gm, "$2 $1");

  // Transform [1], [4] into markdown links with citation hash for custom rendering
  return sanitized.replace(/\[(\d+)\]/g, "[[#$1]](#citation-$1)");
}

// Highlights ticket numbers (#31444, #27399...) and citation highlights with amber badge
function highlightSnippetTokens(node: React.ReactNode): React.ReactNode {
  if (typeof node === "string") {
    const parts = node.split(/(#\d+)/g);
    if (parts.length === 1) return node;
    return parts.map((part, i) => {
      if (/#\d+/.test(part)) {
        return (
          <span
            key={i}
            className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-amber-300 text-amber-950 font-mono font-bold text-xs border border-amber-400 shadow-2xs"
          >
            {part}
          </span>
        );
      }
      return part;
    });
  }
  if (Array.isArray(node)) {
    return node.map((child, i) => <span key={i}>{highlightSnippetTokens(child)}</span>);
  }
  return node;
}

// Normalizes snippet text where newlines may have been flattened during chunking and reconstructs tables
function formatSnippetMarkdown(raw: string): string {
  if (!raw) return "";
  let text = raw;

  // Clean and convert raw CKEditor HTML table tags (e.g. from OpenProject tickets)
  if (text.includes("<table") || text.includes("<figure")) {
    text = text.replace(/<figure[^>]*>/gi, "").replace(/<\/figure>/gi, "");
    if (typeof window !== "undefined") {
      try {
        const parser = new DOMParser();
        text = text.replace(/<table[\s\S]*?<\/table>/gi, (tableHtml) => {
          const doc = parser.parseFromString(tableHtml, "text/html");
          const rows = Array.from(doc.querySelectorAll("tr"))
            .map((tr) =>
              Array.from(tr.querySelectorAll("th, td")).map((c) => c.textContent?.trim() || "")
            )
            .filter((r) => r.some((c) => c.length > 0));
          if (rows.length === 0) return "";
          const maxCols = Math.max(...rows.map((r) => r.length));
          const norm = rows.map((r) => [...r, ...Array(maxCols - r.length).fill("")]);
          const mdLines = [
            "| " + (norm[0] || []).join(" | ") + " |",
            "| " + Array(maxCols).fill("---").join(" | ") + " |",
            ...norm.slice(1).map((r) => "| " + r.join(" | ") + " |"),
          ];
          return "\n\n" + mdLines.join("\n") + "\n\n";
        });
      } catch {}
    }
    text = text
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<p[^>]*>/gi, "")
      .replace(/<[^>]+>/g, " ");
  }

  // Detect table fragments only for search listings containing MULTIPLE ticket rows (e.g. "#1234 | Task | ...")
  const ticketRows = text.split("\n").filter((l) => /^\s*\|?\s*#\d+\s*\|/.test(l));
  if (ticketRows.length >= 2) {
    // Clean up multiple adjacent pipes
    text = text.replace(/\|\s*\|\s*\|/g, " |\n| ");
    text = text.replace(/\|\s*\|\s*/g, " |\n| ");
    // Break line before each ticket entry like "#27399 |"
    text = text.replace(/(?:\s*\|\s*)?(#\d+\s*\|)/g, " |\n| $1");

    const rawLines = text
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && l !== "|");
    const tableRows: string[] = [];
    const leadLines: string[] = [];

    for (const line of rawLines) {
      if (line.includes("|")) {
        let r = line;
        if (!r.startsWith("|")) r = "| " + r;
        if (!r.endsWith("|")) r = r + " |";
        r = r.replace(/\|\s*\|\s*/g, "| ");
        tableRows.push(r);
      } else {
        leadLines.push(line);
      }
    }

    if (tableRows.length > 0) {
      const header =
        "| Mục / ID | Loại (Type) | Trạng thái (Status) | Độ ưu tiên | Phụ trách (Assignee) | Tiêu đề công việc (Subject) |";
      const separator = "|:---|:---|:---|:---|:---|:---|";
      return (
        (leadLines.length ? leadLines.join("\n\n") + "\n\n" : "") +
        [header, separator, ...tableRows].join("\n")
      );
    }
  }

  // Restore markdown headings: "Access Tag: internal ## Summary Statistics" -> "\n\n## Summary Statistics"
  text = text.replace(/([^\n])\s+(#{1,4}\s+)/g, "$1\n\n$2");

  // Restore markdown bullet points: "Phân loại theo công việc - Bug: 22 - Feature: 7" -> "\n- Bug: 22\n- Feature: 7"
  text = text.replace(/([^\n])\s+([*-]\s+)/g, "$1\n$2");

  // Restore table header rows and dividing lines
  text = text.replace(/([^\n])\s+(\|[-:|\s]+\|)/g, "$1\n$2");

  // Restore common metadata field breaks
  text = text.replace(
    /([^\n])\s+(\*\*(?:Total|Access Tag|Author|Assignee|Created|Updated|Status|Priority|Description|Comment|Breakdown|Type)[^*:]*\*\*:?)/gi,
    "$1\n\n$2"
  );

  return text.trim();
}

function formatCitationScore(score?: number | null): number {
  if (score == null) return 95;
  // If score is a raw RRF fusion score (typically <= 0.05 when k=60), normalize against max possible 2 / 61
  if (score > 0 && score <= 0.05) {
    const maxRrf = 2.0 / 61.0;
    return Math.min(100, Math.max(1, Math.round((score / maxRrf) * 100)));
  }
  // If score is 0.0 - 1.0 (normalized cosine or normalized RRF)
  if (score <= 1.0) {
    return Math.min(100, Math.max(1, Math.round(score * 100)));
  }
  return Math.min(100, Math.max(1, Math.round(score)));
}

export default function ChatPlaygroundPage() {
  const { t } = useTranslation();
  const { activeProject, activeProjectId } = useProjects();
  const [inputQuery, setInputQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, "helpful" | "unhelpful">>({});
  const [modalCitation, setModalCitation] = useState<Citation | null>(null);
  const [modalViewMode, setModalViewMode] = useState<"markdown" | "raw">("markdown");
  const [showHistory, setShowHistory] = useState(() => {
    if (typeof window !== "undefined") {
      return window.innerWidth >= 1024;
    }
    return true;
  });
  const [historySearch, setHistorySearch] = useState("");
  const [mobileActiveTab, setMobileActiveTab] = useState<"chat" | "inspector">("chat");

  const {
    conversations,
    activeId,
    messages,
    fetchingHistory,
    activeCitation,
    selectConversation,
    startNewChat,
    deleteChatThread,
    selectCitation,
  } = useConversations();
  const { loading, currentStage, sendQuery, stopQuery } = useChatQuery();

  const chatBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: loading ? "auto" : "smooth" });
  }, [messages, loading]);

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === "assistant");
  const citationsToShow: Citation[] = lastAssistantMsg?.citations || [];

  const filteredConversations = useMemo(() => {
    if (!historySearch.trim()) return conversations;
    return conversations.filter((c) =>
      (c.title || "").toLowerCase().includes(historySearch.toLowerCase())
    );
  }, [conversations, historySearch]);

  const activeConv = useMemo(() => {
    return conversations.find((c) => c.id === activeId);
  }, [conversations, activeId]);

  const handleSend = (textToSend?: string) => {
    const q = textToSend || inputQuery;
    if (!q.trim() || loading) return;
    sendQuery(q);
    if (!textToSend) {
      setInputQuery("");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleFeedback = async (queryId: string | undefined, verdict: "helpful" | "unhelpful") => {
    if (!queryId) return;
    try {
      await submitFeedback({ query_id: queryId, verdict: verdict === "helpful" ? "accept" : "reject" });
      setFeedbackSent((prev) => ({ ...prev, [queryId]: verdict }));
    } catch (err) {
      console.warn("Feedback submission failed:", err);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <AppShell>
      <div className="w-full p-3 sm:p-4 lg:p-6">
        <div className="flex flex-col w-full gap-space-md">
          {/* Header */}
          <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-xs border border-outline-variant/30 flex flex-col xl:flex-row xl:items-center justify-between gap-space-md">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 font-body-sm text-xs text-on-surface-variant">
                <span>{t("playground.breadcrumb_home", "Trang chủ")}</span>
                <span className="text-outline-variant">/</span>
                <span>{activeProject?.name || activeProjectId || t("playground.breadcrumb_project", "Dự án")}</span>
                <span className="text-outline-variant">/</span>
                <span className="text-on-surface font-medium">{t("playground.breadcrumb_chat", "Trợ lý AI")}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 pt-1">
                <h1 className="font-headline-lg text-lg sm:text-2xl text-on-surface font-bold tracking-tight">
                  {t("playground.title", "Trợ lý AI & Tra cứu Tri thức")}
                </h1>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 text-xs font-semibold shadow-xs">
                  <span className="material-symbols-outlined text-[15px]">verified</span>
                  <span>{activeProject ? activeProject.name : t("playground.scope_badge", { project: "Default" })}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile / Tablet Tab Switcher (< lg:) */}
          <div className="flex lg:hidden items-center p-1 bg-surface-container-lowest rounded-xl border border-outline-variant/30 shadow-2xs gap-1">
            <button
              onClick={() => setMobileActiveTab("chat")}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                mobileActiveTab === "chat"
                  ? "bg-primary text-white shadow-xs"
                  : "text-on-surface-variant hover:bg-surface-container-low"
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">smart_toy</span>
              <span>{t("playground.chat_tab", "Khung trò chuyện")}</span>
            </button>
            <button
              onClick={() => setMobileActiveTab("inspector")}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                mobileActiveTab === "inspector"
                  ? "bg-primary text-white shadow-xs"
                  : "text-on-surface-variant hover:bg-surface-container-low"
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">library_books</span>
              <span>{t("playground.inspector_tab", "Nguồn trích dẫn")}</span>
              {citationsToShow.length > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                    mobileActiveTab === "inspector"
                      ? "bg-white/20 text-white"
                      : "bg-primary/10 text-primary"
                  }`}
                >
                  {citationsToShow.length}
                </span>
              )}
            </button>
          </div>

          {/* Main 2-Column Split: 60% Playground + 40% Retrieval Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-md items-start">
            {/* Left Column: Chat Playground (Span 7) */}
            <div
              className={`lg:col-span-7 flex-col bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 h-[calc(100vh-13rem)] min-h-[560px] overflow-hidden ${
                mobileActiveTab === "chat" ? "flex" : "hidden lg:flex"
              }`}
            >
              {/* Top Config Toolbar */}
              <div className="px-space-md py-3 bg-surface-container-low flex items-center justify-between gap-3 border-b border-surface-container-high shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    onClick={() => setShowHistory((prev) => !prev)}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-all font-label-sm text-xs font-semibold shadow-xs shrink-0 ${
                      showHistory
                        ? "bg-primary text-on-primary border-primary"
                        : "bg-surface-container-lowest text-on-surface hover:bg-surface-container-high border-outline-variant/30"
                    }`}
                    title={t("chat.toggle_history_tooltip", "Ẩn / Hiện lịch sử phiên chat")}
                  >
                    <span className="material-symbols-outlined text-[17px]">history</span>
                    <span className="hidden sm:inline">{t("chat.history", "Lịch sử")}</span>
                    {conversations.length > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                          showHistory ? "bg-white/20 text-white" : "bg-primary/10 text-primary"
                        }`}
                      >
                        {conversations.length}
                      </span>
                    )}
                  </button>

                  <div className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0 shadow-xs">
                    <span className="material-symbols-outlined text-[18px]">smart_toy</span>
                  </div>
                  <div className="min-w-0">
                    <div className="font-label-md text-xs font-bold text-on-surface truncate">
                      {activeConv ? activeConv.title : t("playground.assistant_room", "Không gian Trợ lý Tri thức")}
                    </div>
                    <div className="font-body-sm text-[11px] text-on-surface-variant truncate">
                      {activeConv
                        ? `Phiên #${activeConv.id.slice(0, 8)}`
                        : "Hỗ trợ trả lời câu hỏi và đối soát tài liệu"}
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => startNewChat()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary hover:bg-primary-container transition-all font-label-sm text-xs font-semibold shadow-xs shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]">add_comment</span>
                  <span>{t("playground.new_session", "Đoạn chat mới")}</span>
                </button>
              </div>

              {/* Playground Body: History Panel + Messages Stream */}
              <div className="flex-1 flex overflow-hidden relative">
                {/* Collapsible History Sidebar: Inset on md+, Drawer on mobile */}
                {showHistory && (
                  <>
                    <div
                      className="fixed inset-0 bg-black/40 z-30 md:hidden backdrop-blur-2xs"
                      onClick={() => setShowHistory(false)}
                      aria-hidden="true"
                    />
                    <div className="fixed md:static inset-y-0 left-0 z-40 md:z-auto w-72 sm:w-64 border-r border-surface-container-high bg-surface-container-lowest flex flex-col shrink-0 shadow-2xl md:shadow-none h-full transition-transform">
                      {/* Search & New Chat in Sidebar */}
                      <div className="p-2.5 border-b border-surface-container-high space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-label-sm text-xs font-bold text-on-surface flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-primary text-[16px]">forum</span>
                            <span>{t("chat.history_title", "Lịch sử hội thoại")}</span>
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => {
                                startNewChat();
                                if (typeof window !== "undefined" && window.innerWidth < 768) setShowHistory(false);
                              }}
                              className="text-primary hover:underline text-xs font-semibold flex items-center gap-0.5"
                              title={t("chat.new_session_tooltip", "Tạo phiên mới")}
                            >
                              <span className="material-symbols-outlined text-[14px]">add</span>
                              <span>{t("chat.new", "Mới")}</span>
                            </button>
                            <button
                              onClick={() => setShowHistory(false)}
                              className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high md:hidden"
                              title={t("chat.close_history_tooltip", "Đóng lịch sử")}
                            >
                              <span className="material-symbols-outlined text-[16px]">close</span>
                            </button>
                          </div>
                        </div>
                        <div className="relative">
                          <input
                            type="text"
                            value={historySearch}
                            onChange={(e) => setHistorySearch(e.target.value)}
                            placeholder={t("chat.search_placeholder", "Tìm kiếm phiên chat...")}
                            className="w-full pl-7 pr-7 py-1 text-xs rounded-lg bg-surface-container-low border border-outline-variant/30 text-on-surface placeholder:text-outline focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        <span className="material-symbols-outlined text-[14px] text-outline absolute left-2 top-1/2 -translate-y-1/2">
                          search
                        </span>
                        {historySearch && (
                          <button
                            onClick={() => setHistorySearch("")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface"
                          >
                            <span className="material-symbols-outlined text-[12px]">close</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Conversation list */}
                    <div className="flex-1 overflow-y-auto p-2 space-y-1 bg-surface">
                      {fetchingHistory && (
                        <div className="p-3 text-center text-xs text-primary flex items-center justify-center gap-1.5">
                          <span className="material-symbols-outlined text-[15px] animate-spin">sync</span>
                          <span>{t("common.loading", "Đang tải...")}</span>
                        </div>
                      )}
                      {filteredConversations.length === 0 ? (
                        <div className="h-40 flex flex-col items-center justify-center text-center p-3 text-on-surface-variant">
                          <span className="material-symbols-outlined text-2xl text-outline mb-1">chat_bubble_outline</span>
                          <p className="text-xs font-medium">{t("chat.no_session", "Chưa có phiên chat")}</p>
                          <p className="text-[10px] text-outline mt-0.5">{t("chat.start_new_prompt", "Nhập câu hỏi để bắt đầu phiên mới")}</p>
                        </div>
                      ) : (
                        filteredConversations.map((conv: ConversationItem) => {
                          const isActive = conv.id === activeId;
                          return (
                            <div
                              key={conv.id}
                              onClick={() => {
                                selectConversation(conv.id);
                                if (typeof window !== "undefined" && window.innerWidth < 768) setShowHistory(false);
                              }}
                              className={`group flex items-center justify-between p-2 rounded-lg text-xs cursor-pointer transition-all border ${
                                isActive
                                  ? "bg-primary/10 border-primary/30 text-primary font-semibold shadow-2xs"
                                  : "border-transparent text-on-surface hover:bg-surface-container-high"
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0 pr-1">
                                <span
                                  className={`material-symbols-outlined text-[15px] shrink-0 ${
                                    isActive ? "text-primary" : "text-outline"
                                  }`}
                                >
                                  chat
                                </span>
                                <div className="truncate text-left min-w-0">
                                  <p className="truncate text-xs font-medium leading-snug">
                                    {conv.title || "Phiên chat mới"}
                                  </p>
                                  <span className="text-[10px] text-on-surface-variant/70">
                                    {new Date(conv.created_at).toLocaleDateString("vi-VN", {
                                      month: "numeric",
                                      day: "numeric",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  Modal.confirm({
                                    title: t("chat.confirm_delete_title", "Xóa phiên hội thoại?"),
                                    content: t("chat.confirm_delete_desc", "Hành động này sẽ xóa vĩnh viễn toàn bộ tin nhắn trong phiên chat này."),
                                    okText: t("common.delete", "Xóa"),
                                    okType: "danger",
                                    cancelText: t("common.cancel", "Hủy"),
                                    onOk() {
                                      deleteChatThread(conv.id);
                                      message.success(t("chat.delete_success", "Đã xóa phiên chat"));
                                    },
                                  });
                                }}
                                className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-error/10 hover:text-error text-outline transition-opacity shrink-0 cursor-pointer"
                                title={t("chat.delete_session_tooltip", "Xóa phiên chat")}
                              >
                                <span className="material-symbols-outlined text-[14px]">delete</span>
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              )}

                {/* Messages Stream Column */}
                <div className="flex-1 flex flex-col overflow-hidden min-w-0">
                  {/* Conversation Area */}
                  <div className="flex-1 overflow-y-auto p-space-md space-y-4 bg-surface">
                {/* Welcome Screen if empty */}
                {messages.length === 0 && !loading && (
                  <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
                    <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shadow-xs">
                      <span className="material-symbols-outlined text-3xl">smart_toy</span>
                    </div>
                    <div className="max-w-md space-y-1">
                      <h3 className="font-headline-sm text-base font-bold text-on-surface">
                        {t("playground.welcome_title", "Trợ lý Tri thức Doanh nghiệp")}
                      </h3>
                      <p className="font-body-sm text-xs text-on-surface-variant leading-relaxed">
                        Đặt câu hỏi để tra cứu thông tin từ tài liệu dự án kèm nguồn trích dẫn đối chiếu.
                      </p>
                    </div>
                  </div>
                )}

                {/* Real-time Message Stream */}
                {messages.map((msg, idx) => (
                  <div key={msg.id || idx}>
                    {msg.role === "user" ? (
                      <div className="flex items-start justify-end gap-3">
                        <div className="flex flex-col items-end max-w-[85%]">
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className="font-code-sm text-[11px] text-on-surface-variant">
                              {new Date(msg.created_at).toLocaleTimeString("vi-VN")}
                            </span>
                            <span className="font-label-sm text-xs font-semibold text-on-surface">
                              {t("playground.you", "Bạn")}
                            </span>
                          </div>
                          <div className="p-4 bg-primary text-on-primary rounded-2xl rounded-tr-xs shadow-xs font-body-md text-sm leading-relaxed">
                            {msg.content}
                          </div>
                        </div>
                        <div className="w-9 h-9 rounded-full bg-primary/15 text-primary border border-primary/20 flex items-center justify-center shrink-0 shadow-xs">
                          <span className="material-symbols-outlined text-[18px]">person</span>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-3 mt-4">
                        <div className="w-9 h-9 rounded-full bg-primary text-on-primary flex items-center justify-center shrink-0 shadow-xs">
                          <span className="material-symbols-outlined text-[20px]">smart_toy</span>
                        </div>
                        <div className="flex flex-col max-w-[88%]">
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className="font-label-sm text-xs font-bold text-primary">TGL Solutions Assistant</span>
                          </div>
                          <div className="p-4 bg-surface-container-lowest rounded-2xl rounded-tl-xs shadow-xs space-y-3 font-body-md text-sm text-on-surface border border-outline-variant/20">
                            {msg.content ? (
                              <div className="prose prose-sm max-w-none dark:prose-invert leading-relaxed text-on-surface">
                                <ReactMarkdown
                                  remarkPlugins={[remarkGfm]}
                                  components={{
                                    h1: ({ children }) => <h1 className="text-base font-bold text-on-surface mt-3 mb-1.5">{children}</h1>,
                                    h2: ({ children }) => <h2 className="text-sm font-bold text-on-surface mt-2.5 mb-1">{children}</h2>,
                                    h3: ({ children }) => <h3 className="text-xs font-bold text-on-surface mt-2 mb-1">{children}</h3>,
                                    p: ({ children }) => <p className="mb-2 last:mb-0 text-sm leading-relaxed">{children}</p>,
                                    ul: ({ children }) => <ul className="list-disc pl-5 space-y-1 mb-2 text-sm">{children}</ul>,
                                    ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1 mb-2 text-sm">{children}</ol>,
                                    li: ({ children }) => <li className="text-sm leading-relaxed">{children}</li>,
                                    strong: ({ children }) => <strong className="font-semibold text-on-surface">{children}</strong>,
                                    img: ({ src, alt }: any) => (
                                      <div className="my-3 overflow-hidden rounded-xl border border-outline-variant/30 bg-surface-container-low shadow-xs group">
                                        <div className="relative p-2 flex items-center justify-center bg-black/5 dark:bg-white/5">
                                          {/* eslint-disable-next-line @next/next/no-img-element */}
                                          <img
                                            src={src}
                                            alt={alt || t("playground.spec_image_alt", "Hình ảnh đặc tả / sơ đồ đính kèm")}
                                            className="max-h-96 w-auto max-w-full rounded-lg object-contain transition-transform group-hover:scale-[1.01]"
                                            loading="lazy"
                                          />
                                        </div>
                                        {alt && (
                                          <div className="px-3 py-1.5 text-[11px] font-label-sm text-on-surface-variant border-t border-outline-variant/20 flex items-center justify-between bg-surface-container-high/40">
                                            <span className="truncate">{alt}</span>
                                            <a
                                              href={src}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="text-primary hover:underline flex items-center gap-0.5 shrink-0"
                                              title={t("playground.view_full_image", "Xem ảnh gốc")}
                                            >
                                              <span className="material-symbols-outlined text-[13px]">open_in_new</span>
                                            </a>
                                          </div>
                                        )}
                                      </div>
                                    ),
                                    table: ({ children }) => (
                                      <div className="my-2 overflow-x-auto rounded-lg border border-outline-variant/30 shadow-2xs">
                                        <table className="min-w-full text-xs border-collapse">{children}</table>
                                      </div>
                                    ),
                                    th: ({ children }) => <th className="bg-surface-container-high px-2.5 py-1.5 text-left font-semibold border-b border-outline-variant/30 text-on-surface">{children}</th>,
                                    pre: ({ children }) => <div className="my-2.5 overflow-hidden rounded-xl border border-outline-variant/30 shadow-xs bg-[#1E293B] text-slate-100">{children}</div>,
                                    code: ({ className, children, ...props }: any) => {
                                      const match = /language-(\w+)/.exec(className || "");
                                      const isBlock = Boolean(match) || (typeof children === "string" && children.includes("\n"));
                                      if (!isBlock) {
                                        return (
                                          <code className="px-1.5 py-0.5 rounded bg-surface-container-high text-primary font-mono text-[12px] font-semibold" {...props}>
                                            {children}
                                          </code>
                                        );
                                      }
                                      const rawCode = String(children).replace(/\n$/, "");
                                      return (
                                        <div className="font-mono text-xs">
                                          <div className="flex items-center justify-between px-3 py-1.5 bg-[#0F172A] border-b border-slate-700/60 text-slate-400 text-[11px] select-none">
                                            <span className="font-semibold uppercase tracking-wider text-[10px]">{match ? match[1] : "code"}</span>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                navigator.clipboard.writeText(rawCode);
                                                message.success(t("common.copied_code", "Đã sao chép mã nguồn!"));
                                              }}
                                              className="flex items-center gap-1 hover:text-white transition-colors cursor-pointer text-slate-400 hover:bg-slate-800 px-1.5 py-0.5 rounded"
                                              title={t("common.copy_code_tooltip", "Sao chép mã")}
                                            >
                                              <span className="material-symbols-outlined text-[13px]">content_copy</span>
                                              <span>{t("common.copy", "Sao chép")}</span>
                                            </button>
                                          </div>
                                          <pre className="p-3 overflow-x-auto text-slate-100 leading-relaxed font-mono m-0 bg-transparent">
                                            <code>{children}</code>
                                          </pre>
                                        </div>
                                      );
                                    },
                                    a: ({ href, children }) => {
                                      if (href?.startsWith("#citation-")) {
                                        const marker = parseInt(href.replace("#citation-", ""), 10);
                                        const isSelected = activeCitation === marker;
                                        return (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                              selectCitation(marker);
                                              setMobileActiveTab("inspector");
                                              const el = document.getElementById(`citation-card-${marker}`);
                                              el?.scrollIntoView({ behavior: "smooth", block: "center" });
                                            }}
                                            className={`inline-flex items-center justify-center font-mono text-[11px] px-1.5 py-0.2 mx-0.5 rounded transition-all cursor-pointer shadow-2xs ${
                                              isSelected
                                                ? "bg-amber-400 text-amber-950 ring-2 ring-amber-500 scale-105 shadow-xs font-black"
                                                : "bg-amber-200 hover:bg-amber-300 text-amber-950 border border-amber-400/90 font-bold"
                                            }`}
                                            title={`Xem tài liệu trích dẫn [${marker}]`}
                                          >
                                            {children}
                                          </button>
                                        );
                                      }
                                      return (
                                        <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-medium">
                                          {children}
                                        </a>
                                      );
                                    },
                                  }}
                                >
                                  {prepareAnswerMarkdown(msg.content)}
                                </ReactMarkdown>
                              </div>
                            ) : (
                              <div className="space-y-2 py-1">
                                <div className="flex items-center gap-2 text-primary font-semibold text-xs">
                                  <span className="material-symbols-outlined text-[18px] animate-spin">progress_activity</span>
                                  <span>{currentStage || t("playground.querying_knowledge", "Đang truy vấn kiến thức...")}</span>
                                </div>
                                <div className="h-3 bg-surface-container-high rounded animate-pulse w-3/4"></div>
                                <div className="h-3 bg-surface-container-high rounded animate-pulse w-1/2"></div>
                              </div>
                            )}

                            {/* Citations Chips */}
                            {msg.citations && msg.citations.length > 0 && (
                              <div className="pt-2.5 border-t border-surface-container-high">
                                <div className="font-label-sm text-xs font-semibold text-on-surface-variant mb-2 flex items-center gap-1.5">
                                  <span className="material-symbols-outlined text-primary text-[16px]">fact_check</span>
                                  <span>{t("playground.citations_heading", { count: msg.citations.length })}</span>
                                </div>
                                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                                  {msg.citations.map((c, cIdx) => {
                                    const isSelected = activeCitation === c.marker_index;
                                    return (
                                      <button
                                        key={cIdx}
                                        onClick={() => {
                                          selectCitation(c.marker_index);
                                          const el = document.getElementById(`citation-card-${c.marker_index}`);
                                          el?.scrollIntoView({ behavior: "smooth", block: "center" });
                                        }}
                                        title={c.file_name || c.document_title || "Tài liệu"}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-all font-mono text-[11px] font-medium border shadow-2xs group ${
                                          isSelected
                                            ? "bg-amber-100 text-amber-950 border-amber-400 ring-2 ring-amber-400/60 font-bold"
                                            : "bg-surface-container-low text-on-surface hover:bg-amber-50 hover:border-amber-300 border-outline-variant/30"
                                        }`}
                                      >
                                        <span className="px-1 py-0.2 rounded bg-amber-300 text-amber-950 font-bold text-[10px] shadow-2xs">
                                          #{c.marker_index}
                                        </span>
                                        <span className="truncate max-w-[150px]">{c.file_name || c.document_title || "Tài liệu"}</span>
                                        <span className="material-symbols-outlined text-[12px] opacity-70 group-hover:translate-x-0.5 transition-transform">
                                          arrow_outward
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Actions */}
                          {msg.content && (
                            <div className="flex items-center gap-3 mt-2 px-2 text-on-surface-variant">
                              <button
                                onClick={() => handleFeedback(msg.id, "helpful")}
                                className={`flex items-center gap-1 transition-colors text-xs font-medium ${
                                  feedbackSent[msg.id || ""] === "helpful" ? "text-primary font-bold" : "hover:text-primary"
                                }`}
                              >
                                <span className="material-symbols-outlined text-[16px]">thumb_up</span>
                                <span>{feedbackSent[msg.id || ""] === "helpful" ? "Đã thích" : t("playground.helpful", "Hữu ích")}</span>
                              </button>
                              <button
                                onClick={() => handleFeedback(msg.id, "unhelpful")}
                                className={`flex items-center gap-1 transition-colors text-xs font-medium ${
                                  feedbackSent[msg.id || ""] === "unhelpful" ? "text-error font-bold" : "hover:text-primary"
                                }`}
                              >
                                <span className="material-symbols-outlined text-[16px]">thumb_down</span>
                                <span>{feedbackSent[msg.id || ""] === "unhelpful" ? "Đã phản hồi" : t("playground.not_enough", "Chưa đủ ý")}</span>
                              </button>
                              <button
                                onClick={() => copyToClipboard(msg.content, msg.id || `${idx}`)}
                                className="flex items-center gap-1 hover:text-primary transition-colors text-xs font-medium"
                              >
                                <span className="material-symbols-outlined text-[16px]">content_copy</span>
                                <span>{copiedId === (msg.id || `${idx}`) ? t("playground.copied_short", "Đã chép") : t("playground.copy", "Sao chép")}</span>
                              </button>
                              <span className="ml-auto font-body-sm text-[11px] text-on-surface-variant flex items-center gap-1">
                                <span className="material-symbols-outlined text-[15px] text-primary">shield</span>
                                <span>{t("playground.data_protection_short", "Bảo vệ dữ liệu")}</span>
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                <div ref={chatBottomRef} />
              </div>

              {/* Input Box Area */}
              <div className="p-space-md bg-surface-container-lowest border-t border-surface-container-high shrink-0">
                <div className="relative bg-surface-container-low rounded-xl p-2.5 border border-outline-variant/30 focus-within:ring-2 focus-within:ring-primary focus-within:bg-surface-container-lowest transition-all shadow-xs">
                  <textarea
                    value={inputQuery}
                    onChange={(e) => setInputQuery(e.target.value)}
                    onKeyDown={handleKeyDown}
                    disabled={loading}
                    className="w-full bg-transparent resize-none font-body-md text-xs sm:text-sm text-on-surface placeholder:text-outline focus:outline-none p-1 leading-relaxed"
                    placeholder={t("playground.input_placeholder", "Nhập câu hỏi để tra cứu thông tin từ tài liệu dự án...")}
                    rows={2}
                  />
                  <div className="flex items-center justify-between pt-2 border-t border-surface-container-high/60 mt-1">
                    <div className="flex items-center gap-1.5 text-on-surface-variant">
                      <button
                        type="button"
                        onClick={() => message.info(t("playground.voice_support_alert", "Chức năng ghi âm giọng nói khả dụng trên trình duyệt hỗ trợ."))}
                        className="p-1.5 rounded-lg hover:bg-surface-container-high hover:text-primary transition-colors cursor-pointer"
                        title={t("playground.record_voice", "Ghi âm câu hỏi")}
                      >
                        <span className="material-symbols-outlined text-[18px]">mic</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setInputQuery("")}
                        className="p-1.5 rounded-lg hover:bg-surface-container-high hover:text-error transition-colors cursor-pointer"
                        title={t("playground.clear_input", "Xóa nội dung nhập")}
                      >
                        <span className="material-symbols-outlined text-[18px]">backspace</span>
                      </button>
                      <span className="font-code-sm text-[11px] ml-2 text-outline hidden sm:inline-block">
                        {t("playground.keyboard_hint", "Nhấn Enter để gửi, Shift+Enter để xuống dòng")}
                      </span>
                    </div>
                    {loading ? (
                      <button
                        type="button"
                        onClick={stopQuery}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 bg-error text-white rounded-lg font-label-md text-xs sm:text-sm hover:bg-error/90 transition-all shadow-xs font-semibold shrink-0 cursor-pointer"
                        title={t("playground.stop_button", "Dừng lại")}
                      >
                        <span className="material-symbols-outlined text-[16px]">stop_circle</span>
                        <span>{t("playground.stop_button", "Dừng lại")}</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => handleSend()}
                        disabled={!inputQuery.trim()}
                        className="flex items-center gap-1.5 px-4 py-1.5 bg-primary text-on-primary rounded-lg font-label-md text-xs sm:text-sm hover:bg-primary-container disabled:opacity-50 transition-all shadow-xs font-semibold shrink-0 cursor-pointer"
                      >
                        <span>{t("playground.query_button", "Truy vấn")}</span>
                        <span className="material-symbols-outlined text-[16px]">send</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

            {/* Right Column: Retrieval Inspector (Span 5) */}
            <div
              className={`lg:col-span-5 flex-col bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 h-[calc(100vh-13rem)] min-h-[560px] overflow-hidden ${
                mobileActiveTab === "inspector" ? "flex" : "hidden lg:flex"
              }`}
            >
              {/* Header */}
              <div className="px-space-md py-3 bg-surface-container-low border-b border-surface-container-high shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 shadow-xs">
                      <span className="material-symbols-outlined text-[18px]">library_books</span>
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-headline-sm text-sm font-bold text-on-surface truncate">
                        {t("playground.inspector_title", "Nguồn tài liệu trích xuất")}
                      </h2>
                      <p className="font-body-sm text-[11px] text-on-surface-variant truncate">
                        {citationsToShow.length > 0
                          ? t("playground.inspector_subtitle", { count: citationsToShow.length })
                          : "Chưa có trích dẫn nào"}
                      </p>
                    </div>
                  </div>
                  <div className="px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20 font-label-sm text-[11px] font-semibold flex items-center gap-1 shrink-0">
                    <span className="material-symbols-outlined text-[15px]">verified</span>
                    <span>{t("playground.verified_badge", "Đã đối chiếu")}</span>
                  </div>
                </div>
              </div>

              {/* Citations List Scroll Area */}
              <div className="flex-1 overflow-y-auto p-space-md space-y-3.5 bg-surface">
                {citationsToShow.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-2 text-on-surface-variant">
                    <span className="material-symbols-outlined text-3xl text-outline">fact_check</span>
                    <p className="text-xs font-semibold text-on-surface">{t("playground.citations_empty_title", "Chưa có trích dẫn nào")}</p>
                    <p className="text-[11px] leading-relaxed max-w-xs">
                      {t("playground.citations_empty_desc", "Khi trợ lý AI đối soát các đoạn văn bản trong cơ sở tri thức để giải đáp câu hỏi, các đoạn trích nguồn sẽ tự động xuất hiện tại đây kèm điểm số phù hợp.")}
                    </p>
                  </div>
                ) : (
                  citationsToShow.map((c, idx) => {
                    const isHighlighted = activeCitation === c.marker_index;
                    const fileInfo = getFileIcon(c.file_name || c.document_title);
                    return (
                      <div
                        id={`citation-card-${c.marker_index}`}
                        key={c.passage_id || idx}
                        onClick={() => selectCitation(c.marker_index)}
                        className={`bg-surface-container-lowest rounded-xl p-space-md shadow-xs border transition-all space-y-3 cursor-pointer scroll-mt-20 ${
                          isHighlighted
                            ? "border-amber-400 ring-2 ring-amber-300/90 shadow-md bg-amber-50/40 dark:bg-amber-950/20"
                            : "border-outline-variant/30 hover:border-amber-300/80"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-2xs transition-colors ${
                                isHighlighted
                                  ? "bg-amber-300 text-amber-950 font-bold"
                                  : "bg-surface-container-high"
                              }`}
                            >
                              <span className={`material-symbols-outlined text-[18px] ${isHighlighted ? "text-amber-950" : fileInfo.color}`}>
                                {fileInfo.icon}
                              </span>
                            </div>
                            <div className="flex flex-col min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="px-1.5 py-0.2 rounded bg-amber-300 text-amber-950 border border-amber-400 font-mono text-[11px] font-bold shadow-2xs shrink-0">
                                  #{c.marker_index}
                                </span>
                                <span
                                  className="font-label-md text-xs font-bold text-on-surface truncate"
                                  title={c.file_name || c.document_title || ""}
                                >
                                  {c.file_name || c.document_title || `${t("playground.document_fallback", "Tài liệu")} #${idx + 1}`}
                                </span>
                              </div>
                              <span className="font-body-sm text-[11px] text-on-surface-variant mt-0.5">
                                {c.sheet_name
                                  ? t("playground.chunk_sheet_info", {
                                      sheet: c.sheet_name,
                                      marker: c.marker_index,
                                      id: c.passage_id ? c.passage_id.slice(0, 8) : "",
                                      defaultValue: `Sheet: ${c.sheet_name} · Đoạn #${c.marker_index}`,
                                    })
                                  : /\.(xlsx?|csv|tsv)$/i.test(c.file_name || c.document_title || "")
                                    ? t("playground.chunk_spreadsheet_info", {
                                        marker: c.marker_index,
                                        id: c.passage_id ? c.passage_id.slice(0, 8) : "",
                                        defaultValue: `Bảng tính · Đoạn #${c.marker_index}`,
                                      })
                                    : t("playground.chunk_page_info", {
                                        page: c.page_number ?? 1,
                                        marker: c.marker_index,
                                        id: c.passage_id ? c.passage_id.slice(0, 8) : "",
                                      })}
                              </span>
                            </div>
                          </div>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-label-sm text-[10px] font-semibold shrink-0 whitespace-nowrap">
                            {c.access_tag || t("playground.valid_doc", "Hợp lệ")}
                          </span>
                        </div>

                        {/* Formatted Snippet Quote with Markdown / Tabular Viewer */}
                        <div
                          className={`p-3 rounded-lg border-l-4 text-xs leading-relaxed overflow-hidden transition-colors ${
                            isHighlighted
                              ? "border-amber-400 bg-amber-100/30 dark:bg-amber-950/30 shadow-2xs"
                              : "border-amber-300/80 bg-surface-container-low"
                          }`}
                        >
                          {isTabularCitation(c.snippet, c.file_name || c.document_title, c.sheet_name) ? (
                            <TabularSnippetViewer
                              snippet={c.snippet}
                              fileName={c.file_name || c.document_title || undefined}
                              sheetName={c.sheet_name}
                              compact={true}
                            />
                          ) : (
                            <div className="prose prose-xs max-w-none dark:prose-invert font-sans text-xs break-words [overflow-wrap:anywhere] max-h-56 overflow-y-auto pr-1">
                              <ReactMarkdown
                                remarkPlugins={[remarkGfm]}
                                components={{
                                  h1: ({ children }) => (
                                    <h1 className="text-xs font-bold text-primary mt-1 mb-1 border-b border-outline-variant/30 pb-0.5">
                                      {children}
                                    </h1>
                                  ),
                                  h2: ({ children }) => (
                                    <h2 className="text-xs font-bold text-primary mt-1.5 mb-1 pb-0.5 border-b border-outline-variant/30">
                                      {children}
                                    </h2>
                                  ),
                                  h3: ({ children }) => (
                                    <h3 className="text-[11px] font-semibold text-on-surface mt-1 mb-0.5">
                                      {children}
                                    </h3>
                                  ),
                                  p: ({ children }) => (
                                    <p className="my-1 text-xs text-on-surface leading-relaxed">
                                      {highlightSnippetTokens(children)}
                                    </p>
                                  ),
                                  ul: ({ children }) => <ul className="list-disc pl-4 space-y-0.5 my-1 text-xs">{children}</ul>,
                                  ol: ({ children }) => <ol className="list-decimal pl-4 space-y-0.5 my-1 text-xs">{children}</ol>,
                                  li: ({ children }) => (
                                    <li className="text-xs text-on-surface leading-normal">
                                      {highlightSnippetTokens(children)}
                                    </li>
                                  ),
                                  strong: ({ children }) => <strong className="font-semibold text-on-surface">{children}</strong>,
                                  img: ({ src, alt }: any) => (
                                    <div className="my-2 overflow-hidden rounded-xl border border-outline-variant/30 bg-surface-container-low shadow-2xs group">
                                      <div className="relative p-1.5 flex items-center justify-center bg-black/5 dark:bg-white/5">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={src}
                                          alt={alt || t("playground.spec_image_alt", "Hình ảnh đặc tả / sơ đồ đính kèm")}
                                          className="max-h-48 w-auto max-w-full rounded-lg object-contain transition-transform group-hover:scale-[1.01]"
                                          loading="lazy"
                                        />
                                      </div>
                                      {alt && (
                                        <div className="px-2.5 py-1 text-[10px] font-label-sm text-on-surface-variant border-t border-outline-variant/20 flex items-center justify-between bg-surface-container-high/40">
                                          <span className="truncate">{alt}</span>
                                          <a
                                            href={src}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-primary hover:underline flex items-center gap-0.5 shrink-0"
                                            title={t("playground.view_full_image", "Xem ảnh gốc")}
                                          >
                                            <span className="material-symbols-outlined text-[12px]">open_in_new</span>
                                          </a>
                                        </div>
                                      )}
                                    </div>
                                  ),
                                  table: ({ children }) => (
                                    <div className="my-1.5 overflow-x-auto rounded border border-outline-variant/30 shadow-2xs bg-surface-container-lowest">
                                      <table className="min-w-full text-[10px] border-collapse">{children}</table>
                                    </div>
                                  ),
                                  tr: ({ children }) => (
                                    <tr className="border-b border-outline-variant/20 hover:bg-amber-50/50 dark:hover:bg-amber-950/20 transition-colors">
                                      {children}
                                    </tr>
                                  ),
                                  th: ({ children }) => (
                                    <th className="bg-surface-container-high px-2 py-1 text-left font-semibold border-b border-outline-variant/30 text-on-surface">
                                      {children}
                                    </th>
                                  ),
                                  td: ({ children }) => (
                                    <td className="px-2 py-1 border-b border-outline-variant/20">
                                      {highlightSnippetTokens(children)}
                                    </td>
                                  ),
                                }}
                              >
                                {formatSnippetMarkdown(c.snippet)}
                              </ReactMarkdown>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between pt-1 font-body-sm text-xs text-on-surface-variant">
                          <div className="flex items-center gap-1 text-primary font-medium text-xs">
                            <span className="material-symbols-outlined text-[15px]">verified</span>
                            <span>{t("playground.match_score", { score: formatCitationScore(c.score) })}</span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setModalCitation(c);
                            }}
                            className="font-code-sm text-[11px] text-primary hover:underline flex items-center gap-0.5 font-medium"
                          >
                            <span>{t("playground.view_chunk_detail", "Xem chi tiết")}</span>
                            <span className="material-symbols-outlined text-[13px]">open_in_new</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Citation Source Footer */}
              <div className="p-3 bg-surface-container-low border-t border-surface-container-high/60 flex items-center justify-between font-code-sm text-[11px] text-on-surface-variant">
                <span className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-primary text-[15px]">verified</span>
                  <span>{t("playground.citation_source_status", "Nguồn trích dẫn xác thực")}</span>
                </span>
                <span className="text-primary font-semibold font-mono">{citationsToShow.length} {t("playground.sources_count", "nguồn")}</span>
              </div>
            </div>
          </div>

      {/* Modal View Full Citation Excerpt */}
      {modalCitation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-surface-container-lowest rounded-2xl shadow-xl border border-outline-variant/40 w-[94vw] max-w-5xl xl:max-w-6xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in duration-200">
            {/* Modal Header */}
            <div className="p-4 bg-surface-container-low border-b border-surface-container-high flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  <span className={`material-symbols-outlined text-[22px] ${getFileIcon(modalCitation.file_name).color}`}>
                    {getFileIcon(modalCitation.file_name).icon}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-amber-300 text-amber-950 border border-amber-400 font-mono text-xs font-bold shadow-2xs">
                      #{modalCitation.marker_index}
                    </span>
                    <h3 className="font-headline-sm text-sm font-bold text-on-surface truncate max-w-md lg:max-w-xl">
                      {modalCitation.file_name || modalCitation.document_title || "Chi tiết đoạn trích dẫn"}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 text-[11px] font-semibold">
                      {modalCitation.access_tag || "internal"}
                    </span>
                  </div>
                  <p className="font-body-sm text-xs text-on-surface-variant mt-0.5 flex items-center gap-1.5 flex-wrap">
                    <span>
                      {modalCitation.sheet_name
                        ? t("playground.chunk_sheet_info", {
                            sheet: modalCitation.sheet_name,
                            marker: modalCitation.marker_index,
                            id: modalCitation.passage_id,
                            defaultValue: `Sheet: ${modalCitation.sheet_name} · Đoạn #${modalCitation.marker_index}`,
                          })
                        : /\.(xlsx?|csv|tsv)$/i.test(modalCitation.file_name || modalCitation.document_title || "")
                          ? t("playground.chunk_spreadsheet_info", {
                              marker: modalCitation.marker_index,
                              id: modalCitation.passage_id,
                              defaultValue: `Bảng tính · Đoạn #${modalCitation.marker_index}`,
                            })
                          : t("playground.chunk_page_info", {
                              page: modalCitation.page_number ?? 1,
                              marker: modalCitation.marker_index,
                              id: modalCitation.passage_id,
                              defaultValue: `Trang ${modalCitation.page_number ?? 1} · Đoạn #${modalCitation.marker_index}`,
                            })}
                    </span>
                    <span>·</span>
                    <span className="text-primary font-medium">
                      {t("playground.match_score", { score: formatCitationScore(modalCitation.score) })}
                    </span>
                    {modalCitation.passage_id && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-[11px] text-outline">
                          ID: {modalCitation.passage_id.slice(0, 8)}...
                        </span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="inline-flex rounded-lg bg-surface-container-high p-0.5 text-xs font-medium border border-outline-variant/30">
                  <button
                    type="button"
                    onClick={() => setModalViewMode("markdown")}
                    className={`px-2.5 py-1 rounded-md transition-colors font-medium flex items-center gap-1 ${
                      modalViewMode === "markdown"
                        ? "bg-surface-container-lowest text-primary font-bold shadow-2xs"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]">preview</span>
                    <span className="hidden sm:inline">{t("playground.format_markdown", "Định dạng")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalViewMode("raw")}
                    className={`px-2.5 py-1 rounded-md transition-colors font-medium flex items-center gap-1 ${
                      modalViewMode === "raw"
                        ? "bg-surface-container-lowest text-primary font-bold shadow-2xs"
                        : "text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]">code</span>
                    <span className="hidden sm:inline">{t("playground.format_raw", "Thô (Raw)")}</span>
                  </button>
                </div>

                <button
                  onClick={() => setModalCitation(null)}
                  className="p-1.5 rounded-lg hover:bg-surface-container-high text-on-surface-variant transition-colors"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="p-5 overflow-y-auto flex-1 bg-surface space-y-4">
              {modalViewMode === "markdown" ? (
                isTabularCitation(modalCitation.snippet, modalCitation.file_name || modalCitation.document_title, modalCitation.sheet_name) ? (
                  <div className="rounded-xl border border-outline-variant/30 overflow-hidden bg-surface-container-lowest shadow-2xs">
                    <TabularSnippetViewer
                      snippet={modalCitation.snippet}
                      fileName={modalCitation.file_name || modalCitation.document_title || undefined}
                      sheetName={modalCitation.sheet_name}
                      compact={false}
                    />
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-surface-container-lowest border-l-4 border-amber-400 border border-outline-variant/30 text-sm leading-relaxed text-on-surface font-sans prose prose-sm max-w-none dark:prose-invert overflow-x-auto break-words [overflow-wrap:anywhere]">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        h1: ({ children }) => (
                          <h1 className="text-base font-bold text-primary mt-2 mb-2 pb-1 border-b border-outline-variant/30">
                            {children}
                          </h1>
                        ),
                        h2: ({ children }) => (
                          <h2 className="text-sm font-bold text-primary mt-2 mb-1.5 pb-1 border-b border-outline-variant/30">
                            {children}
                          </h2>
                        ),
                        h3: ({ children }) => <h3 className="text-xs font-bold text-on-surface mt-1.5 mb-1">{children}</h3>,
                        p: ({ children }) => (
                          <p className="mb-2 text-sm leading-relaxed text-on-surface">
                            {highlightSnippetTokens(children)}
                          </p>
                        ),
                        ul: ({ children }) => <ul className="list-disc pl-5 space-y-1 mb-2 text-sm">{children}</ul>,
                        ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1 mb-2 text-sm">{children}</ol>,
                        li: ({ children }) => (
                          <li className="text-sm leading-relaxed text-on-surface">
                            {highlightSnippetTokens(children)}
                          </li>
                        ),
                        strong: ({ children }) => <strong className="font-semibold text-on-surface">{children}</strong>,
                        img: ({ src, alt }: any) => (
                          <div className="my-3 overflow-hidden rounded-xl border border-outline-variant/30 bg-surface-container-low shadow-xs group">
                            <div className="relative p-2 flex items-center justify-center bg-black/5 dark:bg-white/5">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={src}
                                alt={alt || t("playground.spec_image_alt", "Hình ảnh đặc tả / sơ đồ đính kèm")}
                                className="max-h-96 w-auto max-w-full rounded-lg object-contain transition-transform group-hover:scale-[1.01]"
                                loading="lazy"
                              />
                            </div>
                            {alt && (
                              <div className="px-3 py-1.5 text-[11px] font-label-sm text-on-surface-variant border-t border-outline-variant/20 flex items-center justify-between bg-surface-container-high/40">
                                <span className="truncate">{alt}</span>
                                <a
                                  href={src}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-primary hover:underline flex items-center gap-0.5 shrink-0"
                                  title={t("playground.view_full_image", "Xem ảnh gốc")}
                                >
                                  <span className="material-symbols-outlined text-[13px]">open_in_new</span>
                                </a>
                              </div>
                            )}
                          </div>
                        ),
                        table: ({ children }) => (
                          <div className="my-3 overflow-x-auto rounded-lg border border-outline-variant/30 shadow-2xs bg-surface-container-lowest">
                            <table className="min-w-full text-xs border-collapse">{children}</table>
                          </div>
                        ),
                        tr: ({ children }) => (
                          <tr className="border-b border-outline-variant/20 hover:bg-amber-50/50 dark:hover:bg-amber-950/20 transition-colors">
                            {children}
                          </tr>
                        ),
                        th: ({ children }) => (
                          <th className="bg-surface-container-high px-3 py-2 text-left font-semibold border-b border-outline-variant/30 text-on-surface whitespace-nowrap">
                            {children}
                          </th>
                        ),
                        td: ({ children }) => (
                          <td className="px-3 py-2 border-b border-outline-variant/20 text-on-surface">
                            {highlightSnippetTokens(children)}
                          </td>
                        ),
                      }}
                    >
                      {formatSnippetMarkdown(modalCitation.snippet)}
                    </ReactMarkdown>
                  </div>
                )
              ) : (
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/30 font-mono text-xs text-on-surface whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto break-words [overflow-wrap:anywhere]">
                  {modalCitation.snippet}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-3 bg-surface-container-low border-t border-surface-container-high flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {isTabularCitation(modalCitation.snippet, modalCitation.file_name || modalCitation.document_title, modalCitation.sheet_name) && (
                  <button
                    onClick={() => {
                      const table = parseTabularData(modalCitation.snippet);
                      if (table) {
                        const tsv = [
                          table.headers.join("\t"),
                          ...table.rows.map((r) => r.join("\t")),
                        ].join("\n");
                        navigator.clipboard.writeText(tsv);
                        message.success(t("playground.copied_tsv", "Đã sao chép bảng dưới dạng TSV (dán được vào Excel)!"));
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-300/60 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-2xs"
                  >
                    <span className="material-symbols-outlined text-[16px]">table_chart</span>
                    <span>{t("playground.copy_tsv", "Sao chép dạng bảng (Excel)")}</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(modalCitation.snippet);
                    message.success(t("playground.copied_snippet", "Đã sao chép nội dung đoạn trích!"));
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-surface-container-highest hover:bg-surface-container-high text-on-surface font-label-md text-xs font-semibold transition-colors flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[16px]">content_copy</span>
                  <span>{t("playground.copy_snippet", "Sao chép đoạn trích")}</span>
                </button>
                <button
                  onClick={() => setModalCitation(null)}
                  className="px-4 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs font-semibold transition-colors"
                >
                  {t("common.close", "Đóng")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
        </div>
      </div>
    </AppShell>
  );
}
