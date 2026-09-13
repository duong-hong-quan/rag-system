import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import { addMessage, setActiveCitation, setActiveId, setLoading } from "@/modules/conversations/store/conversationSlice";
import { runQuery } from "@/modules/chat/api/queryApi";
import type { ChatMessageItem } from "@/modules/shared/types/api";
import { useConversations } from "@/modules/conversations/hooks/useConversations";

export function useChatQuery() {
  const dispatch = useAppDispatch();
  const activeProjectId = useAppSelector((state) => state.project.activeProjectId);
  const activeId = useAppSelector((state) => state.conversation.activeId);
  const loading = useAppSelector((state) => state.conversation.loading);
  const { fetchConversations } = useConversations();

  const sendQuery = async (queryText: string) => {
    if (!queryText.trim() || loading) return;

    dispatch(setLoading(true));
    dispatch(setActiveCitation(null));

    // Optimistically add user message
    const tempUserMsg: ChatMessageItem = {
      id: `temp-user-${Date.now()}`,
      conversation_id: activeId || "",
      role: "user",
      content: queryText,
      created_at: new Date().toISOString(),
    };
    dispatch(addMessage(tempUserMsg));

    try {
      const response = await runQuery(
        queryText,
        activeId || undefined,
        activeProjectId || undefined
      );

      if (response.conversation_id && response.conversation_id !== activeId) {
        dispatch(setActiveId(response.conversation_id));
        await fetchConversations();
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

      dispatch(addMessage(assistantMsg));
    } catch (err) {
      console.error("Failed to run RAG query:", err);
    } finally {
      dispatch(setLoading(false));
    }
  };

  return {
    loading,
    sendQuery,
  };
}
