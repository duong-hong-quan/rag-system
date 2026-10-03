import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import {
  addMessage,
  appendLastMessageToken,
  remapActiveCitationMessage,
  setActiveCitation,
  setActiveId,
  setConversations,
  setCurrentStage,
  setLoading,
  updateLastAssistantMessage,
} from "@/modules/conversations/store/conversationSlice";
import { listConversations } from "@/modules/conversations/api/conversationApi";
import { runQueryStream } from "@/modules/chat/api/queryApi";
import type { ChatMessageItem } from "@/modules/shared/types/api";

export function useChatQuery() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const activeProjectId = useAppSelector((state) => state.project.activeProjectId);
  const activeId = useAppSelector((state) => state.conversation.activeId);
  const loading = useAppSelector((state) => state.conversation.loading);
  const currentStage = useAppSelector((state) => state.conversation.currentStage);
  const abortControllerRef = useRef<AbortController | null>(null);

  const stopQuery = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const sendQuery = async (queryText: string, userId?: string, accessTags?: string[]) => {
    if (!queryText.trim() || loading) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    dispatch(setLoading(true));
    dispatch(setCurrentStage(t("playground.stage_starting", "Đang khởi tạo chu trình truy vấn...")));
    dispatch(setActiveCitation(null));

    // 1. Optimistically add user message
    const tempUserMsg: ChatMessageItem = {
      id: `temp-user-${Date.now()}`,
      conversation_id: activeId || "",
      role: "user",
      content: queryText,
      created_at: new Date().toISOString(),
    };
    dispatch(addMessage(tempUserMsg));

    // 2. Add placeholder assistant message for streaming tokens
    const streamingAssistantMsg: ChatMessageItem = {
      id: `temp-assistant-${Date.now()}`,
      conversation_id: activeId || "",
      role: "assistant",
      content: "",
      created_at: new Date().toISOString(),
    };
    dispatch(addMessage(streamingAssistantMsg));

    try {
      await runQueryStream(
        queryText,
        {
          onStage: (_stage, message) => {
            dispatch(setCurrentStage(message));
          },
          onSources: (sources) => {
            dispatch(updateLastAssistantMessage({ pending_sources: sources }));
          },
          onToken: (token) => {
            dispatch(appendLastMessageToken(token));
          },
          onDone: async (response) => {
            if (response.conversation_id) {
              if (response.conversation_id !== activeId) {
                dispatch(setActiveId(response.conversation_id));
              }
              try {
                const list = await listConversations(activeProjectId || undefined, userId);
                dispatch(setConversations(list));
              } catch (e) {
                console.warn("Failed to refresh conversations onDone:", e);
              }
            }

            dispatch(
              updateLastAssistantMessage({
                id: response.query_id,
                conversation_id: response.conversation_id || activeId || "",
                content: response.answer,
                citations: response.citations,
                pending_sources: null,
                abstained: response.abstained,
                confidence: response.confidence,
                stage_timings_ms: response.stage_timings_ms,
              })
            );
            if (response.query_id) {
              dispatch(remapActiveCitationMessage({ from: streamingAssistantMsg.id, to: response.query_id }));
            }
          },
        },
        activeId || undefined,
        activeProjectId || undefined,
        userId,
        accessTags,
        controller.signal
      );
    } catch (err: any) {
      if (err.name === "AbortError") {
        dispatch(
          updateLastAssistantMessage({
            abstained: false,
          })
        );
      } else {
        console.error("Failed to run streaming RAG query:", err);
        dispatch(
          updateLastAssistantMessage({
            content:
              err.message ||
              t(
                "playground.query_failed",
                "Rất tiếc, đã xảy ra lỗi trong quá trình xử lý câu hỏi. Vui lòng kiểm tra kết nối mạng và thử lại."
              ),
            abstained: true,
          })
        );
      }
    } finally {
      abortControllerRef.current = null;
      dispatch(setLoading(false));
      dispatch(setCurrentStage(null));
    }
  };

  return {
    loading,
    currentStage,
    sendQuery,
    stopQuery,
  };
}

