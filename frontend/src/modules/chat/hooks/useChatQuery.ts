import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import {
  addMessage,
  appendLastMessageToken,
  setActiveCitation,
  setActiveId,
  setCurrentStage,
  setLoading,
  updateLastAssistantMessage,
} from "@/modules/conversations/store/conversationSlice";
import { runQueryStream } from "@/modules/chat/api/queryApi";
import type { ChatMessageItem } from "@/modules/shared/types/api";
import { useConversations } from "@/modules/conversations/hooks/useConversations";

export function useChatQuery() {
  const dispatch = useAppDispatch();
  const activeProjectId = useAppSelector((state) => state.project.activeProjectId);
  const activeId = useAppSelector((state) => state.conversation.activeId);
  const loading = useAppSelector((state) => state.conversation.loading);
  const currentStage = useAppSelector((state) => state.conversation.currentStage);
  const { fetchConversations } = useConversations();

  const sendQuery = async (queryText: string, userId?: string, accessTags?: string[]) => {
    if (!queryText.trim() || loading) return;

    dispatch(setLoading(true));
    dispatch(setCurrentStage("Starting query pipeline..."));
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
          onToken: (token) => {
            dispatch(appendLastMessageToken(token));
          },
          onDone: async (response) => {
            if (response.conversation_id && response.conversation_id !== activeId) {
              dispatch(setActiveId(response.conversation_id));
              await fetchConversations(userId);
            }

            dispatch(
              updateLastAssistantMessage({
                id: response.query_id,
                conversation_id: response.conversation_id || activeId || "",
                content: response.answer,
                citations: response.citations,
                abstained: response.abstained,
                confidence: response.confidence,
                stage_timings_ms: response.stage_timings_ms,
              })
            );
          },
        },
        activeId || undefined,
        activeProjectId || undefined,
        userId,
        accessTags
      );
    } catch (err) {
      console.error("Failed to run streaming RAG query:", err);
      dispatch(
        updateLastAssistantMessage({
          content: "Sorry, an unexpected error occurred while processing your request. Please try again.",
          abstained: true,
        })
      );
    } finally {
      dispatch(setLoading(false));
      dispatch(setCurrentStage(null));
    }
  };

  return {
    loading,
    currentStage,
    sendQuery,
  };
}

