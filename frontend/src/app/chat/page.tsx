"use client";

import { Suspense, useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { App, Modal } from "antd";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";
import { PageAccessGuard } from "@/modules/shared/components/PageAccessGuard";
import { Can } from "@/modules/shared/components/Can";
import { Breadcrumb } from "@/modules/shared/components/Breadcrumb";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { useConversations } from "@/modules/conversations/hooks/useConversations";
import { useChatQuery } from "@/modules/chat/hooks/useChatQuery";
import { submitFeedback } from "@/modules/chat/api/queryApi";
import { AbstentionNotice } from "@/modules/chat/components/AbstentionNotice";
import { ConfidenceBadge } from "@/modules/chat/components/ConfidenceBadge";
import type { ConversationItem } from "@/modules/shared/types/api";
import { prepareAnswerMarkdown, parseCitationHrefGroup } from "@/modules/citations/markers";
import {
  citationTitle,
  isExcelCitation,
  normalizeCitations,
  type NormalizedCitation,
} from "@/modules/citations/normalizeCitation";
import {
  citationLocatorLabel,
  dedupeCitations,
  groupCitationsByDocument,
  orderCitationsByAnswer,
} from "@/modules/citations/hooks/useSourceFileActions";
import { describeCitation } from "@/modules/citations/registry";
import { CitationMarker } from "@/modules/citations/components/CitationMarker";
import { citationHighlightTerms } from "@/modules/citations/highlight";
import { CitationPanel } from "@/modules/citations/components/CitationPanel";
import { CitationPreviewModal } from "@/modules/citations/components/CitationPreviewModal";
import { ExportBundleModal } from "@/modules/citations/components/ExportBundleModal";

const SPLIT_STORAGE_KEY = "chat.splitChatWidthPct";
const DEFAULT_CHAT_WIDTH_PCT = 58;
const MIN_CHAT_WIDTH_PCT = 35;
const MAX_CHAT_WIDTH_PCT = 75;

function ChatPlaygroundContent() {
  const { message } = App.useApp();
  const { t, i18n } = useTranslation();
  const searchParams = useSearchParams();
  const convParam = searchParams.get("conv");
  const { activeProject } = useProjects();
  const [inputQuery, setInputQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, "helpful" | "unhelpful">>({});
  const [modalCitation, setModalCitation] = useState<NormalizedCitation | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const [mobileActiveTab, setMobileActiveTab] = useState<"chat" | "inspector">("chat");
  const appliedConvParamRef = useRef<string | null>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const [chatWidthPct, setChatWidthPct] = useState(DEFAULT_CHAT_WIDTH_PCT);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);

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
  const locale = i18n.language === "en" ? "en-US" : "vi-VN";

  // Hydration-safe default: auto-open side-by-side history only on ultra-wide (>= 1536px) screens
  useEffect(() => {
    const timer = setTimeout(() => {
      if (typeof window !== "undefined" && window.innerWidth >= 1536) {
        setShowHistory(true);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Restore the viewer's preferred chat/sources split (per-browser convenience only).
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = Number(window.localStorage.getItem(SPLIT_STORAGE_KEY));
        if (saved >= MIN_CHAT_WIDTH_PCT && saved <= MAX_CHAT_WIDTH_PCT) setChatWidthPct(saved);
      } catch {
        // Storage unavailable (private mode): keep the default split.
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const commitChatWidth = useCallback((pct: number) => {
    const clamped = Math.round(Math.min(MAX_CHAT_WIDTH_PCT, Math.max(MIN_CHAT_WIDTH_PCT, pct)));
    setChatWidthPct(clamped);
    try {
      window.localStorage.setItem(SPLIT_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = splitRef.current;
    if (!container) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const rect = container.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      commitChatWidth(((ev.clientX - rect.left) / rect.width) * 100);
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };

  // Support deep-linking to a specific conversation via /chat?conv=<id>
  useEffect(() => {
    if (convParam && appliedConvParamRef.current !== convParam) {
      appliedConvParamRef.current = convParam;
      selectConversation(convParam);
    }
  }, [convParam, selectConversation]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: loading ? "auto" : "smooth" });
  }, [messages, loading]);

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === "assistant");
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
  const inspectorMessageId = inspectorMessage?.id ?? null;
  const inspectorCitationsRaw = useMemo(() => normalizeCitations(rawCitations), [rawCitations]);
  const activeMarker =
    activeCitation && activeCitation.messageId === inspectorMessageId ? activeCitation.marker : null;

  const handleSelectCitation = (messageId: string, marker: number, openInspector = false) => {
    selectCitation({ messageId, marker });
    setInspectorCollapsed(false);
    if (openInspector) setMobileActiveTab("inspector");
    if (typeof window !== "undefined" && window.innerWidth < 1536) {
      setShowHistory(false);
    }
  };

  // Normalize + de-duplicate each message's citations once instead of once per marker/chip.
  const normalizedByMessage = useMemo(() => {
    const map = new Map<
      string,
      { list: NormalizedCitation[]; alias: Map<number, number>; citedCount: number }
    >();
    messages.forEach((m, i) => {
      if (m.role === "assistant" && m.citations?.length) {
        const { unique, alias } = dedupeCitations(normalizeCitations(m.citations));
        const { ordered, citedCount } = orderCitationsByAnswer(unique, m.content, alias);
        map.set(m.id || `${i}`, { list: ordered, alias, citedCount });
      }
    });
    return map;
  }, [messages]);

  // Inspector shows the same de-duplicated, answer-ordered list as the message footer.
  const inspectorCitations =
    (inspectorMessageId && !isCandidateSources
      ? normalizedByMessage.get(inspectorMessageId)?.list
      : undefined) ?? inspectorCitationsRaw;

  const highlightTermsFor = useCallback(
    (messageId: string | null, c: NormalizedCitation): string[] => {
      if (!messageId) return [];
      const msg = messages.find((m) => m.id === messageId);
      const entry = normalizedByMessage.get(messageId);
      if (!msg?.content) return [];
      const markers = entry
        ? Array.from(entry.alias.entries())
            .filter(([, canonical]) => canonical === c.marker_index)
            .map(([m]) => m)
        : [c.marker_index];
      return citationHighlightTerms(msg.content, c.snippet, markers);
    },
    [messages, normalizedByMessage],
  );

  const closeModal = useCallback(() => setModalCitation(null), []);

  const filteredConversations = useMemo(() => {
    if (!historySearch.trim()) return conversations;
    return conversations.filter((c) =>
      (c.title || "").toLowerCase().includes(historySearch.toLowerCase()),
    );
  }, [conversations, historySearch]);

  const activeConv = useMemo(() => {
    return conversations.find((c) => c.id === activeId);
  }, [conversations, activeId]);

  const handleSend = (textToSend?: string) => {
    const q = textToSend || inputQuery;
    if (!q.trim() || loading) return;
    void sendQuery(q);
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
    if (!queryId || queryId.startsWith("temp-")) return;
    try {
      await submitFeedback({
        query_id: queryId,
        verdict: verdict === "helpful" ? "accept" : "reject",
      });
      setFeedbackSent((prev) => ({ ...prev, [queryId]: verdict }));
    } catch {
      message.error(t("common.error_occurred", "Đã có lỗi xảy ra, vui lòng thử lại."));
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="w-full p-3 sm:p-4 lg:p-6">
      <div className="flex flex-col w-full gap-space-md">
        {/* Header */}
        <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-xs border border-outline-variant/30 flex flex-col xl:flex-row xl:items-center justify-between gap-space-md">
          <div className="flex flex-col gap-1.5">
            <Breadcrumb
              items={[
                { label: t("common.home", "Trang chủ"), href: "/", icon: "home" },
                { label: activeProject?.name || t("playground.breadcrumb_project", "Dự án"), href: "/" },
                { label: t("playground.breadcrumb_chat", "Trợ lý AI") },
              ]}
            />
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 pt-0.5">
              <h1 className="font-headline-sm text-lg sm:text-xl text-on-surface font-bold tracking-tight">
                {t("playground.title", "Trợ lý AI & Tra cứu Tri thức")}
              </h1>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 text-xs font-semibold shadow-xs whitespace-nowrap">
                <span className="material-symbols-outlined text-[15px]">verified</span>
                <span>
                  {activeProject
                    ? activeProject.name
                    : t("playground.scope_badge", { project: "Default" })}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile / Tablet Tab Switcher (< lg:) */}
        <div className="flex lg:hidden items-center p-1 bg-surface-container-lowest rounded-xl border border-outline-variant/30 shadow-2xs gap-1">
          <button
            type="button"
            data-testid="mobile-tab-chat"
            onClick={() => setMobileActiveTab("chat")}
            className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              mobileActiveTab === "chat"
                ? "bg-primary text-on-primary shadow-xs"
                : "text-on-surface-variant hover:bg-surface-container-low"
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">smart_toy</span>
            <span>{t("playground.chat_tab", "Khung trò chuyện")}</span>
          </button>
          <button
            type="button"
            data-testid="mobile-tab-inspector"
            onClick={() => setMobileActiveTab("inspector")}
            className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              mobileActiveTab === "inspector"
                ? "bg-primary text-on-primary shadow-xs"
                : "text-on-surface-variant hover:bg-surface-container-low"
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">library_books</span>
            <span>{t("playground.inspector_tab", "Nguồn trích dẫn")}</span>
            {inspectorCitations.length > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                  mobileActiveTab === "inspector"
                    ? "bg-on-primary/20 text-on-primary"
                    : "bg-primary/10 text-primary"
                }`}
              >
                {inspectorCitations.length}
              </span>
            )}
          </button>
        </div>

        {/* Main split: chat playground | drag handle | retrieval inspector (resizable on lg+) */}
        <div
          ref={splitRef}
          className="flex flex-col lg:flex-row gap-space-md lg:gap-0 items-stretch"
          style={
            {
              "--chat-w": inspectorCollapsed ? "calc(100% - 1rem)" : `${chatWidthPct}%`,
            } as React.CSSProperties
          }
        >
          {/* Left Column: Chat Playground */}
          <div
            className={`lg:w-[var(--chat-w)] lg:shrink-0 min-w-0 flex-col bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 h-[calc(100dvh-14.5rem)] min-h-[500px] max-h-[820px] overflow-hidden ${
              mobileActiveTab === "chat" ? "flex" : "hidden lg:flex"
            }`}
          >
            {/* Top Config Toolbar */}
            <div className="px-space-md py-3 bg-surface-container-low flex items-center justify-between gap-2.5 border-b border-surface-container-high shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setShowHistory((prev) => !prev)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-all font-label-sm text-xs font-semibold shadow-xs shrink-0 cursor-pointer whitespace-nowrap ${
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
                        showHistory ? "bg-on-primary/20 text-on-primary" : "bg-primary/10 text-primary"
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
                    {activeConv
                      ? activeConv.title
                      : t("playground.assistant_room", "Không gian Trợ lý Tri thức")}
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
                type="button"
                data-testid="chat-new-session"
                onClick={() => startNewChat()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary hover:bg-primary-container transition-all font-label-sm text-xs font-semibold shadow-xs shrink-0 cursor-pointer whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[16px]">add_comment</span>
                <span>{t("playground.new_session", "Đoạn chat mới")}</span>
              </button>
            </div>

            {/* Playground Body: History Panel + Messages Stream */}
            <div className="flex-1 flex overflow-hidden relative">
              {/* Collapsible History Sidebar: Overlay drawer below 2xl (prevents 3-column squeeze at 1440px), static on 2xl+ */}
              {showHistory && (
                <>
                  <div
                    className="absolute inset-0 bg-black/35 z-20 2xl:hidden backdrop-blur-2xs"
                    onClick={() => setShowHistory(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute 2xl:static inset-y-0 left-0 z-30 2xl:z-auto w-64 border-r border-surface-container-high bg-surface-container-lowest flex flex-col shrink-0 shadow-xl 2xl:shadow-none h-full transition-transform">
                    {/* Search & New Chat in Sidebar */}
                    <div className="p-2.5 border-b border-surface-container-high space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-label-sm text-xs font-bold text-on-surface flex items-center gap-1.5 truncate">
                          <span className="material-symbols-outlined text-primary text-[16px] shrink-0">forum</span>
                          <span className="truncate">{t("chat.history_title", "Lịch sử hội thoại")}</span>
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              startNewChat();
                              if (typeof window !== "undefined" && window.innerWidth < 1536) {
                                setShowHistory(false);
                              }
                            }}
                            className="text-primary hover:underline text-xs font-semibold flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                            title={t("chat.new_session_tooltip", "Tạo phiên mới")}
                          >
                            <span className="material-symbols-outlined text-[14px]">add</span>
                            <span>{t("chat.new", "Mới")}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowHistory(false)}
                            className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high 2xl:hidden cursor-pointer"
                            title={t("chat.close_history_tooltip", "Đóng lịch sử")}
                            aria-label={t("chat.close_history_tooltip", "Đóng lịch sử")}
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
                            type="button"
                            onClick={() => setHistorySearch("")}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface cursor-pointer"
                            aria-label={t("common.clear_search", "Xóa tìm kiếm")}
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
                          <span className="material-symbols-outlined text-2xl text-outline mb-1">
                            chat_bubble_outline
                          </span>
                          <p className="text-xs font-medium">{t("chat.no_session", "Chưa có phiên chat")}</p>
                          <p className="text-[10px] text-outline mt-0.5">
                            {t("chat.start_new_prompt", "Nhập câu hỏi để bắt đầu phiên mới")}
                          </p>
                        </div>
                      ) : (
                        filteredConversations.map((conv: ConversationItem) => {
                          const isActive = conv.id === activeId;
                          return (
                            <div
                              key={conv.id}
                              onClick={() => {
                                selectConversation(conv.id);
                                if (typeof window !== "undefined" && window.innerWidth < 1536) {
                                  setShowHistory(false);
                                }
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
                                  <span className="text-[10px] text-on-surface-variant/75">
                                    {new Date(conv.created_at).toLocaleDateString(locale, {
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
                                    content: t(
                                      "chat.confirm_delete_desc",
                                      "Hành động này sẽ xóa vĩnh viễn toàn bộ tin nhắn trong phiên chat này.",
                                    ),
                                    okText: t("common.delete", "Xóa"),
                                    okType: "danger",
                                    cancelText: t("common.cancel", "Hủy"),
                                    async onOk() {
                                      try {
                                        await deleteChatThread(conv.id);
                                        message.success(t("chat.delete_success", "Đã xóa phiên chat"));
                                      } catch {
                                        message.error(
                                          t("common.error_occurred", "Đã có lỗi xảy ra, vui lòng thử lại."),
                                        );
                                      }
                                    },
                                  });
                                }}
                                className="opacity-100 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 p-1 rounded hover:bg-error/10 hover:text-error text-outline transition-opacity shrink-0 cursor-pointer"
                                title={t("chat.delete_session_tooltip", "Xóa phiên chat")}
                                aria-label={t("chat.delete_session_tooltip", "Xóa phiên chat")}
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
                  {messages.map((msg, idx) => {
                    const msgEntry = normalizedByMessage.get(msg.id || `${idx}`);
                    const msgCitations = msgEntry?.list ?? [];
                    const resolveMarker = (m: number) => msgEntry?.alias.get(m) ?? m;
                    const msgKey = msg.id || `${idx}`;
                    const citedCount = msgEntry?.citedCount ?? 0;
                    const hiddenCount =
                      citedCount > 0 && !expandedSources[msgKey] ? msgCitations.length - citedCount : 0;
                    const visibleCitations =
                      hiddenCount > 0 ? msgCitations.slice(0, citedCount) : msgCitations;
                    return (
                    <div key={msg.id || idx}>
                      {msg.role === "user" ? (
                        <div data-testid="user-message-bubble" className="flex items-start justify-end gap-3">
                          <div className="flex flex-col items-end max-w-[85%]">
                            <div className="flex items-center gap-2 mb-1.5">
                              <span className="font-code-sm text-[11px] text-on-surface-variant">
                                {new Date(msg.created_at).toLocaleTimeString(locale)}
                              </span>
                              <span className="font-label-sm text-xs font-semibold text-on-surface">
                                {t("playground.you", "Bạn")}
                              </span>
                            </div>
                            <div className="p-3.5 sm:p-4 bg-primary text-on-primary rounded-2xl rounded-tr-xs shadow-xs font-body-md text-sm leading-relaxed break-words">
                              {msg.content}
                            </div>
                          </div>
                          <div className="w-9 h-9 rounded-full bg-primary/15 text-primary border border-primary/20 flex items-center justify-center shrink-0 shadow-xs">
                            <span className="material-symbols-outlined text-[18px]">person</span>
                          </div>
                        </div>
                      ) : (
                        <div data-testid="assistant-message-bubble" className="flex items-start gap-3 mt-4">
                          <div className="w-9 h-9 rounded-full bg-primary text-on-primary flex items-center justify-center shrink-0 shadow-xs">
                            <span className="material-symbols-outlined text-[20px]">smart_toy</span>
                          </div>
                          <div className="flex flex-col flex-1 min-w-0 max-w-[92%]">
                            <div className="flex items-center flex-wrap gap-2 mb-1.5">
                              <span className="font-label-sm text-xs font-bold text-primary">
                                {t("chat.assistant_name", "TGL Solutions Assistant")}
                              </span>
                              {typeof msg.confidence === "number" && !msg.abstained && !msg.error && (
                                <ConfidenceBadge confidence={msg.confidence} />
                              )}
                              {msg.cache_hit && (
                                <span
                                  data-testid="cache-hit-badge"
                                  title={t(
                                    "playground.cache_hit_tooltip",
                                    "Kết quả đã xác thực được phục vụ tức thì từ bộ nhớ đệm phân quyền của dự án",
                                  )}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-code-sm text-[10px] font-semibold whitespace-nowrap"
                                >
                                  <span className="material-symbols-outlined text-[12px]">bolt</span>
                                  <span>{t("playground.cache_hit_badge", "Cache tức thì")}</span>
                                </span>
                              )}
                            </div>
                            <div className="p-3.5 sm:p-4 bg-surface-container-lowest rounded-2xl rounded-tl-xs shadow-xs space-y-3 font-body-md text-sm text-on-surface border border-outline-variant/20">
                              {msg.content ? (
                                msg.error ? (
                                  <div
                                    data-testid="query-error-notice"
                                    className="rounded-xl border border-error/30 bg-error-container/30 p-3.5 space-y-2 text-on-surface"
                                  >
                                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-error/15 text-error text-xs font-semibold">
                                      <span className="material-symbols-outlined text-[15px]">error</span>
                                      <span>{t("playground.error_badge", "Gián đoạn kết nối truy vấn")}</span>
                                    </div>
                                    <p className="text-sm text-on-surface leading-relaxed">{msg.content}</p>
                                    {idx > 0 && messages[idx - 1]?.role === "user" && (
                                      <button
                                        type="button"
                                        data-testid="query-retry-button"
                                        disabled={loading}
                                        onClick={() => handleSend(messages[idx - 1]?.content)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary hover:bg-primary-container text-xs font-semibold transition-all shadow-2xs cursor-pointer disabled:opacity-50"
                                      >
                                        <span className="material-symbols-outlined text-[15px]">refresh</span>
                                        <span>{t("playground.retry_button", "Thử lại")}</span>
                                      </button>
                                    )}
                                  </div>
                                ) : msg.abstained ? (
                                  <AbstentionNotice message={msg.content} />
                                ) : (
                                  <div className="prose prose-sm max-w-none dark:prose-invert leading-relaxed text-on-surface">
                                    <ReactMarkdown
                                      remarkPlugins={[remarkGfm]}
                                      components={{
                                        h1: ({ children }) => (
                                          <h1 className="text-base font-bold text-on-surface mt-3 mb-1.5">
                                            {children}
                                          </h1>
                                        ),
                                        h2: ({ children }) => (
                                          <h2 className="text-sm font-bold text-on-surface mt-2.5 mb-1">
                                            {children}
                                          </h2>
                                        ),
                                        h3: ({ children }) => (
                                          <h3 className="text-xs font-bold text-on-surface mt-2 mb-1">
                                            {children}
                                          </h3>
                                        ),
                                        p: ({ children }) => (
                                          <p className="mb-2 last:mb-0 text-sm leading-relaxed">{children}</p>
                                        ),
                                        ul: ({ children }) => (
                                          <ul className="list-disc pl-5 space-y-1 mb-2 text-sm">{children}</ul>
                                        ),
                                        ol: ({ children }) => (
                                          <ol className="list-decimal pl-5 space-y-1 mb-2 text-sm">{children}</ol>
                                        ),
                                        li: ({ children }) => (
                                          <li className="text-sm leading-relaxed">{children}</li>
                                        ),
                                        strong: ({ children }) => (
                                          <strong className="font-semibold text-on-surface">{children}</strong>
                                        ),
                                        img: ({ src, alt }: { src?: string; alt?: string }) => (
                                          <div className="my-3 overflow-hidden rounded-xl border border-outline-variant/30 bg-surface-container-low shadow-xs group">
                                            <div className="relative p-2 flex items-center justify-center bg-surface-container-high/30">
                                              {/* eslint-disable-next-line @next/next/no-img-element */}
                                              <img
                                                src={src}
                                                alt={
                                                  alt ||
                                                  t(
                                                    "playground.spec_image_alt",
                                                    "Hình ảnh đặc tả / sơ đồ đính kèm",
                                                  )
                                                }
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
                                                  <span className="material-symbols-outlined text-[13px]">
                                                    open_in_new
                                                  </span>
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
                                        th: ({ children }) => (
                                          <th className="bg-surface-container-high px-2.5 py-1.5 text-left font-semibold border-b border-outline-variant/30 text-on-surface">
                                            {children}
                                          </th>
                                        ),
                                        pre: ({ children }) => (
                                          <div className="my-2.5 overflow-hidden rounded-xl border border-outline-variant/30 shadow-xs bg-surface-container-highest text-on-surface">
                                            {children}
                                          </div>
                                        ),
                                        code: ({
                                          className,
                                          children,
                                          ...props
                                        }: {
                                          className?: string;
                                          children?: React.ReactNode;
                                        }) => {
                                          const match = /language-(\w+)/.exec(className || "");
                                          const isBlock =
                                            Boolean(match) ||
                                            (typeof children === "string" && children.includes("\n"));
                                          if (!isBlock) {
                                            return (
                                              <code
                                                className="px-1.5 py-0.5 rounded bg-surface-container-high text-primary font-mono text-[12px] font-semibold"
                                                {...props}
                                              >
                                                {children}
                                              </code>
                                            );
                                          }
                                          const rawCode = String(children).replace(/\n$/, "");
                                          return (
                                            <div className="font-mono text-xs">
                                              <div className="flex items-center justify-between px-3 py-1.5 bg-surface-container-high border-b border-outline-variant/30 text-on-surface-variant text-[11px] select-none">
                                                <span className="font-semibold uppercase tracking-wider text-[10px]">
                                                  {match ? match[1] : t("playground.code_label", "code")}
                                                </span>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    navigator.clipboard.writeText(rawCode);
                                                    message.success(
                                                      t("common.copied_code", "Đã sao chép mã nguồn!"),
                                                    );
                                                  }}
                                                  className="flex items-center gap-1 hover:text-primary transition-colors cursor-pointer text-on-surface-variant hover:bg-surface-container-lowest px-1.5 py-0.5 rounded"
                                                  title={t("common.copy_code_tooltip", "Sao chép mã")}
                                                >
                                                  <span className="material-symbols-outlined text-[13px]">
                                                    content_copy
                                                  </span>
                                                  <span>{t("common.copy", "Sao chép")}</span>
                                                </button>
                                              </div>
                                              <pre className="p-3 overflow-x-auto text-on-surface leading-relaxed font-mono m-0 bg-surface-container-low">
                                                <code>{children}</code>
                                              </pre>
                                            </div>
                                          );
                                        },
                                        a: ({ href, children }) => {
                                          const group = parseCitationHrefGroup(href);
                                          if (group) {
                                            const markers = Array.from(new Set(group.map(resolveMarker)));
                                            return (
                                              <span className="inline-flex items-baseline gap-px whitespace-nowrap">
                                                {markers.map((marker) => (
                                                  <CitationMarker
                                                    key={marker}
                                                    marker={marker}
                                                    selected={
                                                      activeCitation?.messageId === msg.id &&
                                                      activeCitation.marker === marker
                                                    }
                                                    onSelect={(m) => handleSelectCitation(msg.id, m, true)}
                                                    citation={
                                                      msgCitations.find((c) => c.marker_index === marker) ?? null
                                                    }
                                                  />
                                                ))}
                                              </span>
                                            );
                                          }
                                          return (
                                            <a
                                              href={href}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="text-primary hover:underline font-medium"
                                            >
                                              {children}
                                            </a>
                                          );
                                        },
                                      }}
                                    >
                                      {prepareAnswerMarkdown(msg.content)}
                                    </ReactMarkdown>
                                  </div>
                                )
                              ) : (
                                <div className="space-y-2 py-1">
                                  <div className="flex items-center gap-2 text-primary font-semibold text-xs">
                                    <span className="material-symbols-outlined text-[18px] animate-spin">
                                      progress_activity
                                    </span>
                                    <span>
                                      {currentStage ||
                                        t("playground.querying_knowledge", "Đang truy vấn kiến thức...")}
                                    </span>
                                  </div>
                                  <div className="h-3 bg-surface-container-high rounded animate-pulse w-3/4"></div>
                                  <div className="h-3 bg-surface-container-high rounded animate-pulse w-1/2"></div>
                                </div>
                              )}

                              {/* Citations Chips */}
                              {msg.citations && msg.citations.length > 0 && (
                                <div className="pt-2.5 border-t border-surface-container-high">
                                  <div className="font-label-sm text-xs font-semibold text-on-surface-variant mb-2 flex items-center gap-1.5">
                                    <span className="material-symbols-outlined text-primary text-[16px]">
                                      fact_check
                                    </span>
                                    <span>
                                      {t("playground.citations_heading", { count: msgCitations.length })}
                                    </span>
                                  </div>
                                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                                    {groupCitationsByDocument(visibleCitations).map((group) => {
                                      const groupTitle =
                                        citationTitle(group.items[0]!) ??
                                        t("citations.untitledDocument", "Untitled document");
                                      const groupIcon = describeCitation(group.items[0]!, t).icon;
                                      return (
                                        <div
                                          key={group.key}
                                          className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5 px-2.5 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/20"
                                        >
                                          <div className="flex items-center gap-1.5 min-w-0 sm:max-w-[45%] shrink-0">
                                            <span className="material-symbols-outlined text-[16px] text-primary shrink-0">
                                              {groupIcon}
                                            </span>
                                            <span
                                              className="font-label-md text-xs font-semibold text-on-surface truncate"
                                              title={groupTitle}
                                            >
                                              {groupTitle}
                                            </span>
                                          </div>
                                          <div className="flex flex-wrap items-center gap-1 min-w-0">
                                            {group.items.map((c) => {
                                              const isSelected =
                                                activeCitation?.messageId === msg.id &&
                                                activeCitation.marker === c.marker_index;
                                              const chipLocator = citationLocatorLabel(c, t);
                                              const showLocator =
                                                chipLocator != null &&
                                                (!isExcelCitation(c) || c.locator.kind === "sheet");
                                              return (
                                                <button
                                                  key={`${c.passage_id}-${c.marker_index}`}
                                                  type="button"
                                                  data-testid={`citation-chip-${c.marker_index}`}
                                                  onClick={() => handleSelectCitation(msg.id, c.marker_index, true)}
                                                  title={chipLocator ? `${groupTitle} · ${chipLocator}` : groupTitle}
                                                  aria-pressed={isSelected}
                                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                                                    isSelected
                                                      ? "bg-tertiary-fixed text-on-tertiary-fixed ring-2 ring-tertiary/50"
                                                      : "bg-surface-container-lowest text-on-surface-variant border border-outline-variant/30 hover:bg-tertiary-fixed/40 hover:text-on-surface"
                                                  }`}
                                                >
                                                  <span>{c.marker_index}</span>
                                                  {showLocator && chipLocator && (
                                                    <span className="font-normal opacity-80 max-w-[90px] truncate">
                                                      · {chipLocator}
                                                    </span>
                                                  )}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                  {citedCount > 0 && citedCount < msgCitations.length && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedSources((prev) => ({ ...prev, [msgKey]: !prev[msgKey] }))
                                      }
                                      aria-expanded={Boolean(expandedSources[msgKey])}
                                      className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
                                    >
                                      <span className="material-symbols-outlined text-[14px]">
                                        {expandedSources[msgKey] ? "expand_less" : "expand_more"}
                                      </span>
                                      <span>
                                        {expandedSources[msgKey]
                                          ? t("citations.hideUncited", "Ẩn nguồn không được trích trong câu trả lời")
                                          : t("citations.showUncited", {
                                              count: hiddenCount,
                                              defaultValue: `+${hiddenCount} nguồn tham khảo khác`,
                                            })}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Actions (wrap cleanly as single-line pills, never breaking words across 3 lines) */}
                            {msg.content && (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-2 px-1.5 text-on-surface-variant">
                                {!msg.id?.startsWith("temp-") && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleFeedback(msg.id, "helpful")}
                                      className={`inline-flex items-center gap-1 transition-colors text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                                        feedbackSent[msg.id || ""] === "helpful"
                                          ? "text-primary font-bold"
                                          : "hover:text-primary"
                                      }`}
                                    >
                                      <span className="material-symbols-outlined text-[15px]">thumb_up</span>
                                      <span>
                                        {feedbackSent[msg.id || ""] === "helpful"
                                          ? t("chat.liked", "Đã thích")
                                          : t("playground.helpful", "Hữu ích")}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleFeedback(msg.id, "unhelpful")}
                                      className={`inline-flex items-center gap-1 transition-colors text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                                        feedbackSent[msg.id || ""] === "unhelpful"
                                          ? "text-error font-bold"
                                          : "hover:text-primary"
                                      }`}
                                    >
                                      <span className="material-symbols-outlined text-[15px]">thumb_down</span>
                                      <span>
                                        {feedbackSent[msg.id || ""] === "unhelpful"
                                          ? t("chat.feedback_sent", "Đã phản hồi")
                                          : t("playground.not_enough", "Chưa đủ ý")}
                                      </span>
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(msg.content, msg.id || `${idx}`)}
                                  className="inline-flex items-center gap-1 hover:text-primary transition-colors text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[15px]">content_copy</span>
                                  <span>
                                    {copiedId === (msg.id || `${idx}`)
                                      ? t("playground.copied_short", "Đã chép")
                                      : t("playground.copy", "Sao chép")}
                                  </span>
                                </button>
                                {msg.citations && msg.citations.length > 0 && (
                                  <Can I="rag:export">
                                    <button
                                      type="button"
                                      onClick={() => setExportBundleMsg(msg)}
                                      className="inline-flex items-center gap-1 text-secondary hover:opacity-85 transition-opacity text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                                      title={t(
                                        "citations.exportBundle",
                                        "Xuất gói đối soát & tài liệu nguồn",
                                      )}
                                    >
                                      <span className="material-symbols-outlined text-[15px]">
                                        inventory_2
                                      </span>
                                      <span>{t("citations.exportBundleShort", "Gói đối soát")}</span>
                                    </button>
                                  </Can>
                                )}
                                <span className="sm:ml-auto font-body-sm text-[11px] text-on-surface-variant inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                                  <span className="material-symbols-outlined text-[14px] text-primary">
                                    shield
                                  </span>
                                  <span>{t("playground.data_protection_short", "Bảo vệ dữ liệu")}</span>
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                    );
                  })}
                  <div ref={chatBottomRef} />
                </div>

                {/* Input Box Area */}
                <div className="p-3 sm:p-space-md bg-surface-container-lowest border-t border-surface-container-high shrink-0">
                  <div className="relative bg-surface-container-low rounded-xl p-2.5 border border-outline-variant/30 focus-within:ring-2 focus-within:ring-primary focus-within:bg-surface-container-lowest transition-all shadow-xs">
                    <textarea
                      data-testid="chat-input"
                      value={inputQuery}
                      onChange={(e) => setInputQuery(e.target.value)}
                      onKeyDown={handleKeyDown}
                      disabled={loading}
                      className="w-full bg-transparent resize-none font-body-md text-xs sm:text-sm text-on-surface placeholder:text-outline focus:outline-none p-1 leading-relaxed"
                      placeholder={t(
                        "playground.input_placeholder",
                        "Nhập câu hỏi để tra cứu thông tin từ tài liệu dự án...",
                      )}
                      rows={2}
                    />
                    <div className="flex items-center justify-between pt-2 border-t border-surface-container-high/60 mt-1 gap-2">
                      <div className="flex items-center gap-1 text-on-surface-variant min-w-0">
                        <button
                          type="button"
                          onClick={() => setInputQuery("")}
                          disabled={!inputQuery}
                          className="p-1.5 rounded-lg hover:bg-surface-container-high hover:text-error disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                          title={t("playground.clear_input", "Xóa nội dung nhập")}
                          aria-label={t("playground.clear_input", "Xóa nội dung nhập")}
                        >
                          <span className="material-symbols-outlined text-[18px]">backspace</span>
                        </button>
                        <span className="font-code-sm text-[11px] ml-1.5 text-outline hidden sm:inline-block truncate">
                          {t("playground.keyboard_hint", "Nhấn Enter để gửi, Shift+Enter để xuống dòng")}
                        </span>
                      </div>
                      {loading ? (
                        <button
                          type="button"
                          data-testid="chat-stop-button"
                          onClick={stopQuery}
                          className="flex items-center gap-1.5 px-3.5 py-1.5 bg-error text-on-error rounded-lg font-label-md text-xs sm:text-sm hover:opacity-90 transition-all shadow-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                          title={t("playground.stop_button", "Dừng lại")}
                        >
                          <span className="material-symbols-outlined text-[16px]">stop_circle</span>
                          <span>{t("playground.stop_button", "Dừng lại")}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid="chat-submit-button"
                          onClick={() => handleSend()}
                          disabled={!inputQuery.trim()}
                          className="flex items-center gap-1.5 px-4 py-1.5 bg-primary text-on-primary rounded-lg font-label-md text-xs sm:text-sm hover:bg-primary-container disabled:opacity-50 transition-all shadow-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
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

          {/* Drag handle (lg+): drag or use arrow keys to resize; button collapses the sources panel */}
          <div className="hidden lg:flex flex-col items-center justify-center w-space-md shrink-0 relative group">
            {!inspectorCollapsed && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t("playground.resize_split", "Kéo để đổi độ rộng khung chat và khung nguồn")}
                aria-valuenow={chatWidthPct}
                aria-valuemin={MIN_CHAT_WIDTH_PCT}
                aria-valuemax={MAX_CHAT_WIDTH_PCT}
                tabIndex={0}
                title={t("playground.resize_split", "Kéo để đổi độ rộng khung chat và khung nguồn")}
                onPointerDown={handleSplitPointerDown}
                onDoubleClick={() => commitChatWidth(DEFAULT_CHAT_WIDTH_PCT)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") commitChatWidth(chatWidthPct - 2);
                  else if (e.key === "ArrowRight") commitChatWidth(chatWidthPct + 2);
                }}
                className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-3 cursor-col-resize flex items-center justify-center touch-none focus:outline-none"
              >
                <span className="h-12 w-1 rounded-full bg-outline-variant/60 group-hover:bg-primary/60 transition-colors" />
              </div>
            )}
            <button
              type="button"
              onClick={() => setInspectorCollapsed((v) => !v)}
              className="relative z-10 mt-auto mb-3 w-6 h-6 rounded-full bg-surface-container-lowest border border-outline-variant/30 shadow-xs text-on-surface-variant hover:text-primary flex items-center justify-center cursor-pointer"
              title={
                inspectorCollapsed
                  ? t("playground.show_sources_panel", "Hiện khung nguồn")
                  : t("playground.hide_sources_panel", "Ẩn khung nguồn")
              }
              aria-label={
                inspectorCollapsed
                  ? t("playground.show_sources_panel", "Hiện khung nguồn")
                  : t("playground.hide_sources_panel", "Ẩn khung nguồn")
              }
              aria-expanded={!inspectorCollapsed}
            >
              <span className="material-symbols-outlined text-[16px]">
                {inspectorCollapsed ? "left_panel_open" : "right_panel_close"}
              </span>
            </button>
          </div>

          {/* Right Column: Retrieval Inspector */}
          <div
            data-testid="citation-inspector-panel"
            className={`flex-1 min-w-0 flex-col bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 h-[calc(100dvh-14.5rem)] min-h-[500px] max-h-[820px] overflow-hidden ${
              mobileActiveTab === "inspector" ? "flex" : "hidden"
            } ${inspectorCollapsed ? "lg:hidden" : "lg:flex"}`}
          >
            <CitationPanel
              messageId={inspectorMessageId}
              citations={inspectorCitations}
              activeMarker={activeMarker}
              onSelect={(marker) => {
                if (inspectorMessageId) handleSelectCitation(inspectorMessageId, marker);
              }}
              onOpenDetail={setModalCitation}
              getHighlightTerms={(c) => highlightTermsFor(inspectorMessageId, c)}
              isCandidateSources={isCandidateSources}
            />
          </div>
        </div>

        {modalCitation && (
          <CitationPreviewModal
            key={modalCitation.passage_id}
            citation={modalCitation}
            onClose={closeModal}
            highlightTerms={highlightTermsFor(inspectorMessageId, modalCitation)}
          />
        )}
        {exportBundleMsg && (
          <ExportBundleModal
            messageContent={exportBundleMsg.content}
            citations={
              normalizedByMessage.get(exportBundleMsg.id)?.list ?? normalizeCitations(exportBundleMsg.citations)
            }
            onClose={() => setExportBundleMsg(null)}
          />
        )}
      </div>
    </div>
  );
}

export default function ChatPlaygroundPage() {
  return (
    <AppShell>
      <PageAccessGuard requiredActions="rag:query">
        <Suspense fallback={null}>
          <ChatPlaygroundContent />
        </Suspense>
      </PageAccessGuard>
    </AppShell>
  );
}
