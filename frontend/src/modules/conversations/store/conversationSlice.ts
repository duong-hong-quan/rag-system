import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { ChatMessageItem, ConversationItem } from "@/modules/shared/types/api";

/** Identifies one citation marker inside one specific assistant message. */
export interface ActiveCitation {
  messageId: string;
  marker: number;
}

interface ConversationState {
  conversations: ConversationItem[];
  activeId: string | null;
  messages: ChatMessageItem[];
  loading: boolean;
  currentStage: string | null;
  fetchingHistory: boolean;
  activeCitation: ActiveCitation | null;
}

const initialState: ConversationState = {
  conversations: [],
  activeId: null,
  messages: [],
  loading: false,
  currentStage: null,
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
    setCurrentStage: (state, action: PayloadAction<string | null>) => {
      state.currentStage = action.payload;
    },
    appendLastMessageToken: (state, action: PayloadAction<string>) => {
      const lastMsg = state.messages[state.messages.length - 1];
      if (lastMsg && lastMsg.role === "assistant") {
        lastMsg.content += action.payload;
      }
    },
    updateLastAssistantMessage: (state, action: PayloadAction<Partial<ChatMessageItem>>) => {
      const lastMsg = state.messages[state.messages.length - 1];
      if (lastMsg && lastMsg.role === "assistant") {
        Object.assign(lastMsg, action.payload);
      }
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
    setActiveCitation: (state, action: PayloadAction<ActiveCitation | null>) => {
      state.activeCitation = action.payload;
    },
    /** Re-targets the selected marker when a streaming message receives its final id. */
    remapActiveCitationMessage: (state, action: PayloadAction<{ from: string; to: string }>) => {
      if (state.activeCitation?.messageId === action.payload.from) {
        state.activeCitation.messageId = action.payload.to;
      }
    },
    resetChat: (state) => {
      state.activeId = null;
      state.messages = [];
      state.activeCitation = null;
      state.currentStage = null;
    },
  },
});

export const {
  setConversations,
  setActiveId,
  setMessages,
  addMessage,
  setCurrentStage,
  appendLastMessageToken,
  updateLastAssistantMessage,
  removeConversation,
  setLoading,
  setFetchingHistory,
  setActiveCitation,
  remapActiveCitationMessage,
  resetChat,
} = conversationSlice.actions;

export default conversationSlice.reducer;

