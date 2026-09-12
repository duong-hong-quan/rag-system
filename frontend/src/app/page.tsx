"use client";

import { useEffect, useState } from "react";
import { TopBar } from "@/components/layout/TopBar";
import { ConversationHistory } from "@/components/chat/ConversationHistory";
import { QueryInput } from "@/components/chat/QueryInput";
import { AnswerPanel } from "@/components/chat/AnswerPanel";
import { CitationSidebar } from "@/components/chat/CitationSidebar";
import { FeedbackControls } from "@/components/chat/FeedbackControls";
import { ExportButton } from "@/components/chat/ExportButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { runQuery } from "@/lib/api/queryApi";
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
} from "@/lib/api/conversationApi";
import type { ChatMessageItem, ConversationItem, QueryResponse } from "@/types/api";

const PROMPT_SUGGESTIONS = [
  "Dự án contract openex là gì?",
  "Cụ thể quyền liên quan đến bảng nào?",
  "Quyền hạn của chức năng contract là gì?",
];

export default function HomePage() {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [activeCitation, setActiveCitation] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchingHistory, setFetchingHistory] = useState(false);

  // Load conversations on mount
  useEffect(() => {
    loadConversations();
  }, []);

  const loadConversations = async () => {
    try {
      const list = await listConversations();
      setConversations(list);
    } catch (e) {
      console.error("Failed to load conversations:", e);
    }
  };

  // Load message thread when activeId changes
  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    setFetchingHistory(true);
    getConversation(activeId)
      .then((detail) => {
        setMessages(detail.messages || []);
      })
      .catch((e) => {
        console.error("Failed to fetch conversation detail:", e);
        setMessages([]);
      })
      .finally(() => {
        setFetchingHistory(false);
      });
  }, [activeId]);

  const handleNewChat = () => {
    setActiveId(null);
    setMessages([]);
    setActiveCitation(null);
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeId === id) {
        handleNewChat();
      }
    } catch (e) {
      console.error("Failed to delete conversation:", e);
    }
  };

  const handleSubmit = async (query: string) => {
    setLoading(true);
    setActiveCitation(null);

    // Optimistically add user query to messages
    const tempUserMsg: ChatMessageItem = {
      id: `temp-user-${Date.now()}`,
      conversation_id: activeId || "",
      role: "user",
      content: query,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);

    try {
      const response = await runQuery(query, activeId || undefined);

      // If this was a new chat, backend created a new conversation_id
      if (response.conversation_id && response.conversation_id !== activeId) {
        setActiveId(response.conversation_id);
        await loadConversations();
      }

      const assistantMsg: ChatMessageItem = {
        id: response.query_id,
        conversation_id: response.conversation_id || activeId || "",
        role: "assistant",
        content: response.answer,
        citations: response.citations,
        abstained: response.abstained,
        confidence: response.confidence,
        stage_timings_ms: response.stage_timings_ms,
        created_at: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (e) {
      console.error("Failed runQuery:", e);
    } finally {
      setLoading(false);
    }
  };

  // Get active assistant citations for sidebar
  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === "assistant");
  const activeCitations = lastAssistantMsg?.citations || [];

  return (
    <div className="flex h-screen flex-col bg-canvas">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <ConversationHistory
          conversations={conversations}
          activeId={activeId}
          onSelect={setActiveId}
          onNewChat={handleNewChat}
          onDelete={handleDeleteConversation}
        />

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {messages.length === 0 && !loading && !fetchingHistory && (
              <div className="flex flex-col items-center justify-center h-full max-w-xl mx-auto text-center space-y-6 pt-12">
                <div className="rounded-full bg-accent/10 p-4 text-accent">
                  <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                    />
                  </svg>
                </div>
                <div>
                  <h2 className="text-xl font-semibold text-fg-primary">Enterprise Document QA</h2>
                  <p className="text-sm text-fg-muted mt-1">
                    Đặt câu hỏi để tra cứu thông tin chính xác từ kho tài liệu dự án của bạn.
                  </p>
                </div>

                <div className="w-full space-y-2 text-left">
                  <span className="text-xs font-semibold text-fg-muted uppercase tracking-wider">
                    Gợi ý câu hỏi
                  </span>
                  <div className="grid gap-2">
                    {PROMPT_SUGGESTIONS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => handleSubmit(prompt)}
                        className="rounded-lg border border-black/10 bg-surface p-3 text-left text-sm text-fg-secondary hover:border-accent hover:text-fg-primary transition-all shadow-xs"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {fetchingHistory && (
              <div className="space-y-4 max-w-3xl mx-auto">
                <Skeleton className="h-6 w-1/3" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-5/6" />
              </div>
            )}

            {messages.map((msg, idx) => (
              <div key={msg.id || idx} className="max-w-3xl mx-auto space-y-3">
                {msg.role === "user" ? (
                  <div className="flex justify-end">
                    <div className="rounded-2xl rounded-tr-xs bg-accent text-white px-4 py-2.5 max-w-xl text-sm font-medium shadow-xs">
                      {msg.content}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl rounded-tl-xs border border-black/10 bg-surface p-5 shadow-xs space-y-4">
                    <AnswerPanel
                      response={{
                        query_id: msg.id,
                        answer: msg.content,
                        citations: msg.citations || [],
                        abstained: !!msg.abstained,
                        confidence: msg.confidence ?? 0.95,
                        stage_timings_ms: msg.stage_timings_ms || {},
                      }}
                      activeCitation={activeCitation}
                      onCitationClick={setActiveCitation}
                    />
                    {!msg.abstained && (
                      <div className="flex items-center justify-between border-t border-black/5 pt-3">
                        <FeedbackControls queryId={msg.id} />
                        <ExportButton
                          response={{
                            query_id: msg.id,
                            answer: msg.content,
                            citations: msg.citations || [],
                            abstained: !!msg.abstained,
                            confidence: msg.confidence ?? 0.95,
                            stage_timings_ms: msg.stage_timings_ms || {},
                          }}
                          query={messages[idx - 1]?.content || ""}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="max-w-3xl mx-auto space-y-3">
                <div className="rounded-2xl rounded-tl-xs border border-black/10 bg-surface p-5 shadow-xs space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="h-2 w-2 rounded-full bg-accent animate-ping" />
                    <span className="text-xs font-medium text-fg-muted">Đang tìm kiếm & suy luận...</span>
                  </div>
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              </div>
            )}
          </div>
          <QueryInput onSubmit={handleSubmit} disabled={loading} />
        </main>

        {activeCitations.length > 0 && (
          <CitationSidebar
            citations={activeCitations}
            activeCitation={activeCitation}
            onSelect={setActiveCitation}
          />
        )}
      </div>
    </div>
  );
}
