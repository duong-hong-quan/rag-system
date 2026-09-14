import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import type { User } from "../types";

interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isInitialized: boolean;
}

const getInitialAuth = (): { user: User | null; token: string | null } => {
  if (typeof window === "undefined") {
    return { user: null, token: null };
  }
  try {
    const storedToken = localStorage.getItem("tgl_rag_token");
    const storedUser = localStorage.getItem("tgl_rag_user");
    if (storedToken && storedUser) {
      return {
        token: storedToken,
        user: JSON.parse(storedUser),
      };
    }
  } catch (err) {
    console.warn("Failed to restore auth session:", err);
  }
  return { user: null, token: null };
};

const initialSession = getInitialAuth();

const initialState: AuthState = {
  user: initialSession.user,
  token: initialSession.token,
  isAuthenticated: !!initialSession.token,
  isInitialized: false,
};

export const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    initializeAuth: (state) => {
      const session = getInitialAuth();
      state.user = session.user;
      state.token = session.token;
      state.isAuthenticated = !!session.token;
      state.isInitialized = true;
    },
    setCredentials: (
      state,
      action: PayloadAction<{ user: User; token: string }>
    ) => {
      state.user = action.payload.user;
      state.token = action.payload.token;
      state.isAuthenticated = true;
      state.isInitialized = true;
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("tgl_rag_token", action.payload.token);
          localStorage.setItem("tgl_rag_user", JSON.stringify(action.payload.user));
        } catch (err) {
          console.warn("Failed to persist auth session:", err);
        }
      }
    },
    logout: (state) => {
      state.user = null;
      state.token = null;
      state.isAuthenticated = false;
      state.isInitialized = true;
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem("tgl_rag_token");
          localStorage.removeItem("tgl_rag_user");
        } catch (err) {
          console.warn("Failed to clear auth session:", err);
        }
      }
    },
  },
});

export const { initializeAuth, setCredentials, logout } = authSlice.actions;
export default authSlice.reducer;
