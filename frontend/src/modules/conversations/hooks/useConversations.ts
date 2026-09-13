import { useEffect } from "react";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import {
  removeConversation,
  resetChat,
  setActiveCitation,
  setActiveId,
  setConversations,
  setFetchingHistory,
  setMessages,
} from "@/modules/conversations/store/conversationSlice";
import {
  deleteConversation,
  getConversation,
  listConversations,
} from "@/modules/conversations/api/conversationApi";

export function useConversations() {
  const dispatch = useAppDispatch();
  const activeProjectId = useAppSelector((state) => state.project.activeProjectId);
  const { conversations, activeId, messages, fetchingHistory, activeCitation } =
    useAppSelector((state) => state.conversation);

  const fetchConversations = async (userId?: string) => {
    try {
      const list = await listConversations(activeProjectId || undefined, userId);
      dispatch(setConversations(list));
    } catch (err) {
      console.error("Failed to load conversations:", err);
    }
  };

  useEffect(() => {
    fetchConversations();
    dispatch(resetChat());
  }, [activeProjectId]);

  useEffect(() => {
    if (!activeId) {
      return;
    }

    // Check if the current messages in Redux already belong to this conversation
    const hasCurrentMessages =
      messages.length > 0 &&
      messages.some((m) => m.conversation_id === activeId);

    if (hasCurrentMessages) {
      return;
    }

    dispatch(setFetchingHistory(true));
    getConversation(activeId)
      .then((detail) => {
        if (detail?.messages) {
          dispatch(setMessages(detail.messages));
        }
      })
      .catch((err) => {
        console.warn("Failed to get conversation detail:", err);
      })
      .finally(() => {
        dispatch(setFetchingHistory(false));
      });
  }, [activeId]);

  const selectConversation = (id: string | null) => {
    if (id === null) {
      dispatch(resetChat());
      return;
    }
    if (id === activeId) return;
    dispatch(setMessages([]));
    dispatch(setActiveId(id));
  };

  const startNewChat = () => {
    dispatch(resetChat());
  };

  const deleteChatThread = async (id: string) => {
    try {
      await deleteConversation(id);
      dispatch(removeConversation(id));
    } catch (err) {
      console.error("Failed to delete conversation:", err);
    }
  };

  const selectCitation = (markerIndex: number | null) => {
    dispatch(setActiveCitation(markerIndex));
  };

  return {
    conversations,
    activeId,
    messages,
    fetchingHistory,
    activeCitation,
    selectConversation,
    startNewChat,
    deleteChatThread,
    selectCitation,
    fetchConversations,
  };
}
