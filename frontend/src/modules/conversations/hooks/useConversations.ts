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
  const messagesCountRef = useRef<number>(messages.length);

  useEffect(() => {
    messagesCountRef.current = messages.length;
  }, [messages.length]);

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
    void fetchConversations();
    if (isInitialMount.current) {
      isInitialMount.current = false;
      prevProjectIdRef.current = activeProjectId;
    } else if (prevProjectIdRef.current !== activeProjectId) {
      prevProjectIdRef.current = activeProjectId;
      lastLoadedIdRef.current = null;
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

    // Preserve live streamed messages (including confidence, query_id, stage_timings_ms)
    // when a brand-new conversation receives its server ID on stream completion.
    if (messagesCountRef.current > 0) {
      return;
    }

    let cancelled = false;
    dispatch(setFetchingHistory(true));
    getConversation(activeId)
      .then((detail) => {
        if (!cancelled && detail?.messages) {
          dispatch(setMessages(detail.messages));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn("Failed to get conversation detail:", err);
        }
      })
      .finally(() => {
        if (!cancelled) {
          dispatch(setFetchingHistory(false));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeId, dispatch]);

  const selectConversation = useCallback(
    (id: string | null) => {
      if (id === null) {
        lastLoadedIdRef.current = null;
        dispatch(resetChat());
        return;
      }
      if (id === activeId && messagesCountRef.current > 0) return;
      lastLoadedIdRef.current = null;
      messagesCountRef.current = 0;
      dispatch(setActiveCitation(null));
      dispatch(setMessages([]));
      dispatch(setActiveId(id));
    },
    [activeId, dispatch]
  );

  const startNewChat = useCallback(() => {
    lastLoadedIdRef.current = null;
    messagesCountRef.current = 0;
    dispatch(resetChat());
  }, [dispatch]);

  const deleteChatThread = useCallback(
    async (id: string) => {
      await deleteConversation(id);
      if (lastLoadedIdRef.current === id) {
        lastLoadedIdRef.current = null;
      }
      dispatch(removeConversation(id));
    },
    [dispatch]
  );

  const selectCitation = useCallback(
    (selection: ActiveCitation | null) => {
      dispatch(setActiveCitation(selection));
    },
    [dispatch]
  );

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
