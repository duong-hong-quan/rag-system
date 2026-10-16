"use client";

import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { Modal, message } from "antd";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AppShell } from "@/modules/shared/components/AppShell";
import { useConversations } from "@/modules/conversations/hooks/useConversations";
import { useChatQuery } from "@/modules/chat/hooks/useChatQuery";
import { submitFeedback } from "@/modules/chat/api/queryApi";
import { useTranslation } from "react-i18next";
import type { ConversationItem } from "@/modules/shared/types/api";
import { prepareAnswerMarkdown, parseCitationHref } from "@/modules/citations/markers";
import {
  citationTitle,
  isExcelCitation,
  normalizeCitations,
  type NormalizedCitation,
} from "@/modules/citations/normalizeCitation";
import { CitationMarker } from "@/modules/citations/components/CitationMarker";
import { CitationPanel } from "@/modules/citations/components/CitationPanel";
import { CitationPreviewModal } from "@/modules/citations/components/CitationPreviewModal";
import { ExportBundleModal } from "@/modules/citations/components/ExportBundleModal";

import { useProjects } from "@/modules/projects/hooks/useProjects";

export default function ChatPlaygroundPage() {
  const { t } = useTranslation();
  const { activeProject, activeProjectId } = useProjects();
  const [inputQuery, setInputQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, "helpful" | "unhelpful">>({});
  const [modalCitation, setModalCitation] = useState<NormalizedCitation | null>(null);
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
  const [exportBundleMsg, setExportBundleMsg] = useState<(typeof messages)[number] | null>(null);

  const chatBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: loading ? "auto" : "smooth" });
  }, [messages, loading]);

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === "assistant");
  // The inspector follows the message of the selected marker; it falls back to the latest answer.
  const inspectorMessage =
    (activeCitation && messages.find((m) => m.id === activeCitation.messageId)) || lastAssistantMsg;
  const isInspectorStreaming = Boolean(
    loading && inspectorMessage && inspectorMessage.id === lastAssistantMsg?.id,
  );
  const rawCitations =
    inspectorMessage?.citations && inspectorMessage.citations.length > 0
      ? inspectorMessage.citations
      : isInspectorStreaming
        ? inspectorMessage?.pending_sources
        : inspectorMessage?.citations;
  const isCandidateSources = Boolean(
    isInspectorStreaming &&
      (!inspectorMessage?.citations || inspectorMessage.citations.length === 0) &&
      (inspectorMessage?.pending_sources?.length ?? 0) > 0,
  );
  const inspectorCitations = useMemo(
    () => normalizeCitations(rawCitations),
    [rawCitations],
  );
  const inspectorMessageId = inspectorMessage?.id ?? null;
  const activeMarker =
    activeCitation && activeCitation.messageId === inspectorMessageId ? activeCitation.marker : null;

  const handleSelectCitation = (messageId: string, marker: number, openInspector = false) => {
    selectCitation({ messageId, marker });
    if (openInspector) setMobileActiveTab("inspector");
  };

  const closeModal = useCallback(() => setModalCitation(null), []);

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
              {inspectorCitations.length > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                    mobileActiveTab === "inspector"
                      ? "bg-white/20 text-white"
                      : "bg-primary/10 text-primary"
                  }`}
                >
                  {inspectorCitations.length}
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
                        ? t("chat.session_subtitle", {
                            id: activeConv.id.slice(0, 8),
                            defaultValue: `Phiên #${activeConv.id.slice(0, 8)}`,
                          })
                        : t("chat.session_subtitle_default", "Hỗ trợ trả lời câu hỏi và đối soát tài liệu")}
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
                                    {conv.title || t("chat.new_session_default", "Phiên chat mới")}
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
                        {t(
                          "chat.welcome_desc",
                          "Đặt câu hỏi để tra cứu thông tin từ tài liệu dự án kèm nguồn trích dẫn đối chiếu.",
                        )}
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
                            <span className="font-label-sm text-xs font-bold text-primary">
                              {t("chat.assistant_name", "TGL Solutions Assistant")}
                            </span>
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
                                      const marker = parseCitationHref(href);
                                      if (marker != null) {
                                        const normList = normalizeCitations(msg.citations);
                                        const targetCit = normList.find((c) => c.marker_index === marker);
                                        const docTitle = targetCit ? citationTitle(targetCit) : null;
                                        const pageNum =
                                          targetCit && targetCit.locator.kind === "page"
                                            ? targetCit.locator.page_start
                                            : 1;
                                        const isXls = targetCit ? isExcelCitation(targetCit) : false;

                                        return (
                                          <CitationMarker
                                            marker={marker}
                                            selected={
                                              activeCitation?.messageId === msg.id &&
                                              activeCitation.marker === marker
                                            }
                                            onSelect={(m) => handleSelectCitation(msg.id, m, true)}
                                            documentTitle={docTitle}
                                            pageNumber={pageNum}
                                            isExcel={isXls}
                                          />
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
                                  {normalizeCitations(msg.citations).map((c) => {
                                    const isSelected =
                                      activeCitation?.messageId === msg.id && activeCitation.marker === c.marker_index;
                                    const chipTitle = citationTitle(c) ?? t("citations.untitledDocument", "Untitled document");
                                    return (
                                      <button
                                        key={`${c.passage_id}-${c.marker_index}`}
                                        type="button"
                                        onClick={() => handleSelectCitation(msg.id, c.marker_index)}
                                        title={chipTitle}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition-all font-mono text-[11px] font-medium border shadow-2xs group ${
                                          isSelected
                                            ? "bg-amber-100 text-amber-950 border-amber-400 ring-2 ring-amber-400/60 font-bold"
                                            : "bg-surface-container-low text-on-surface hover:bg-amber-50 hover:border-amber-300 border-outline-variant/30"
                                        }`}
                                      >
                                        <span className="px-1 py-0.2 rounded bg-amber-300 text-amber-950 font-bold text-[10px] shadow-2xs">
                                          [{c.marker_index}]
                                        </span>
                                        <span className="truncate max-w-[150px]">{chipTitle}</span>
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
                                <span>
                                  {feedbackSent[msg.id || ""] === "helpful"
                                    ? t("chat.liked", "Đã thích")
                                    : t("playground.helpful", "Hữu ích")}
                                </span>
                              </button>
                              <button
                                onClick={() => handleFeedback(msg.id, "unhelpful")}
                                className={`flex items-center gap-1 transition-colors text-xs font-medium ${
                                  feedbackSent[msg.id || ""] === "unhelpful" ? "text-error font-bold" : "hover:text-primary"
                                }`}
                              >
                                <span className="material-symbols-outlined text-[16px]">thumb_down</span>
                                <span>
                                  {feedbackSent[msg.id || ""] === "unhelpful"
                                    ? t("chat.feedback_sent", "Đã phản hồi")
                                    : t("playground.not_enough", "Chưa đủ ý")}
                                </span>
                              </button>
                              <button
                                onClick={() => copyToClipboard(msg.content, msg.id || `${idx}`)}
                                className="flex items-center gap-1 hover:text-primary transition-colors text-xs font-medium cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[16px]">content_copy</span>
                                <span>{copiedId === (msg.id || `${idx}`) ? t("playground.copied_short", "Đã chép") : t("playground.copy", "Sao chép")}</span>
                              </button>
                              {msg.citations && msg.citations.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setExportBundleMsg(msg)}
                                  className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors text-xs font-semibold cursor-pointer"
                                  title={t("citations.exportBundle", "Xuất gói đối soát & tài liệu nguồn")}
                                >
                                  <span className="material-symbols-outlined text-[16px]">inventory_2</span>
                                  <span>{t("citations.exportBundleShort", "Gói đối soát")}</span>
                                </button>
                              )}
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
              <CitationPanel
                messageId={inspectorMessageId}
                citations={inspectorCitations}
                activeMarker={activeMarker}
                onSelect={(marker) => {
                  if (inspectorMessageId) handleSelectCitation(inspectorMessageId, marker);
                }}
                onOpenDetail={setModalCitation}
                isCandidateSources={isCandidateSources}
              />
            </div>
          </div>

      {modalCitation && (
        <CitationPreviewModal key={modalCitation.passage_id} citation={modalCitation} onClose={closeModal} />
      )}
      {exportBundleMsg && (
        <ExportBundleModal
          messageContent={exportBundleMsg.content}
          citations={normalizeCitations(exportBundleMsg.citations)}
          onClose={() => setExportBundleMsg(null)}
        />
      )}
        </div>
      </div>
    </AppShell>
  );
}
