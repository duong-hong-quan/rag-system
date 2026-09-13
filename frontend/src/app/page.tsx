"use client";

import { TopBar } from "@/modules/shared/components/TopBar";
import { ConversationHistory } from "@/modules/conversations/components/ConversationHistory";
import { QueryInput } from "@/modules/chat/components/QueryInput";
import { AnswerPanel } from "@/modules/chat/components/AnswerPanel";
import { CitationSidebar } from "@/modules/chat/components/CitationSidebar";
import { MessageActions } from "@/modules/chat/components/MessageActions";
import { ProjectModal } from "@/modules/projects/components/ProjectModal";
import { Skeleton } from "@/modules/shared/components/ui/Skeleton";
import { useConversations } from "@/modules/conversations/hooks/useConversations";
import { useChatQuery } from "@/modules/chat/hooks/useChatQuery";
import { useTranslation } from "react-i18next";
import { RobotOutlined, CompassOutlined } from "@ant-design/icons";

const PROMPT_SUGGESTIONS = [
  "Dự án contract openex là gì?",
  "Cụ thể quyền liên quan đến bảng nào?",
  "Quyền hạn của chức năng contract là gì?",
];

export default function HomePage() {
  const { t } = useTranslation();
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

  const { loading, sendQuery } = useChatQuery();

  const lastAssistantMsg = [...messages].reverse().find((m) => m.role === "assistant");
  const activeCitations = lastAssistantMsg?.citations || [];

  return (
    <div className="flex h-screen flex-col bg-gray-50/50">
      <TopBar />
      <ProjectModal />

      <div className="flex min-h-0 flex-1">
        <ConversationHistory
          conversations={conversations}
          activeId={activeId}
          onSelect={selectConversation}
          onNewChat={startNewChat}
          onDelete={deleteChatThread}
        />

        <main className="flex min-w-0 flex-1 flex-col bg-white">
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {messages.length === 0 && !loading && !fetchingHistory && (
              <div className="flex flex-col items-center justify-center h-full max-w-xl mx-auto text-center space-y-6 pt-12">
                <div className="rounded-full bg-blue-50 p-4 text-blue-600 border border-blue-100">
                  <RobotOutlined className="text-3xl" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-gray-900">{t("chat.welcome_title")}</h2>
                  <p className="text-sm text-gray-500 mt-1">{t("chat.welcome_desc")}</p>
                </div>

                <div className="w-full space-y-2 text-left">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-gray-400 uppercase tracking-wider">
                    <CompassOutlined />
                    <span>{t("chat.suggestions_title")}</span>
                  </div>
                  <div className="grid gap-2">
                    {PROMPT_SUGGESTIONS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => sendQuery(prompt)}
                        className="rounded-xl border border-gray-200 bg-gray-50/50 p-3 text-left text-sm text-gray-700 hover:border-blue-500 hover:bg-blue-50/30 hover:text-blue-600 transition-all shadow-2xs"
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
                    <div className="rounded-2xl rounded-tr-xs bg-blue-600 text-white px-4 py-2.5 max-w-xl text-sm font-medium shadow-xs">
                      {msg.content}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl rounded-tl-xs border border-gray-200 bg-white p-5 shadow-xs space-y-3">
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
                      onCitationClick={selectCitation}
                    />
                    {!msg.abstained && (
                      <MessageActions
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
                    )}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="max-w-3xl mx-auto space-y-3">
                <div className="rounded-2xl rounded-tl-xs border border-gray-200 bg-white p-5 shadow-xs space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="h-2 w-2 rounded-full bg-blue-600 animate-ping" />
                    <span className="text-xs font-medium text-gray-500">{t("chat.thinking")}</span>
                  </div>
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              </div>
            )}
          </div>
          <QueryInput onSubmit={sendQuery} disabled={loading} />
        </main>

        {activeCitations.length > 0 && (
          <CitationSidebar
            citations={activeCitations}
            activeCitation={activeCitation}
            onSelect={selectCitation}
          />
        )}
      </div>
    </div>
  );
}
