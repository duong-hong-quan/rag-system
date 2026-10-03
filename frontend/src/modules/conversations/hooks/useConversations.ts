import { useEffect, useCallback, useRef } from "react";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import {
  removeConversation,
  resetChat,
  setActiveCitation,
  setActiveId,
  setConversations,
  setFetchingHistory,
  setMessages,
  type ActiveCitation,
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
  const lastLoadedIdRef = useRef<string | null>(null);
  const prevProjectIdRef = useRef<string | null>(null);
  const isInitialMount = useRef(true);

  const fetchConversations = useCallback(
    async (userId?: string) => {
      try {
        const list = await listConversations(activeProjectId || undefined, userId);
        dispatch(setConversations(list));
      } catch (err) {
        console.error("Failed to load conversations:", err);
      }
    },
    [activeProjectId, dispatch]
  );

  useEffect(() => {
    fetchConversations();
    if (isInitialMount.current) {
      isInitialMount.current = false;
      prevProjectIdRef.current = activeProjectId;
      dispatch(resetChat());
    } else if (prevProjectIdRef.current !== activeProjectId) {
      prevProjectIdRef.current = activeProjectId;
      dispatch(resetChat());
    }
  }, [fetchConversations, activeProjectId, dispatch]);

  useEffect(() => {
    if (!activeId) {
      lastLoadedIdRef.current = null;
      return;
    }

    if (lastLoadedIdRef.current === activeId) {
      return;
    }

    lastLoadedIdRef.current = activeId;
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
  }, [activeId, dispatch]);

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

  const selectCitation = (selection: ActiveCitation | null) => {
    dispatch(setActiveCitation(selection));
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
