import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { ChatMessageItem, ConversationItem } from "@/modules/shared/types/api";

interface ConversationState {
  conversations: ConversationItem[];
  activeId: string | null;
  messages: ChatMessageItem[];
  loading: boolean;
  fetchingHistory: boolean;
  activeCitation: number | null;
}

const initialState: ConversationState = {
  conversations: [],
  activeId: null,
  messages: [],
  loading: false,
  fetchingHistory: false,
  activeCitation: null,
};

export const conversationSlice = createSlice({
  name: "conversation",
  initialState,
  reducers: {
    setConversations: (state, action: PayloadAction<ConversationItem[]>) => {
      state.conversations = action.payload;
    },
    setActiveId: (state, action: PayloadAction<string | null>) => {
      state.activeId = action.payload;
    },
    setMessages: (state, action: PayloadAction<ChatMessageItem[]>) => {
      state.messages = action.payload;
    },
    addMessage: (state, action: PayloadAction<ChatMessageItem>) => {
      state.messages.push(action.payload);
    },
    removeConversation: (state, action: PayloadAction<string>) => {
      state.conversations = state.conversations.filter((c) => c.id !== action.payload);
      if (state.activeId === action.payload) {
        state.activeId = null;
        state.messages = [];
      }
    },
    setLoading: (state, action: PayloadAction<boolean>) => {
      state.loading = action.payload;
    },
    setFetchingHistory: (state, action: PayloadAction<boolean>) => {
      state.fetchingHistory = action.payload;
    },
    setActiveCitation: (state, action: PayloadAction<number | null>) => {
      state.activeCitation = action.payload;
    },
    resetChat: (state) => {
      state.activeId = null;
      state.messages = [];
      state.activeCitation = null;
    },
  },
});

export const {
  setConversations,
  setActiveId,
  setMessages,
  addMessage,
  removeConversation,
  setLoading,
  setFetchingHistory,
  setActiveCitation,
  resetChat,
} = conversationSlice.actions;

export default conversationSlice.reducer;
