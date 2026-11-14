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
    // Purge legacy insecure localStorage token if present
    localStorage.removeItem("tgl_rag_token");
    const storedUser = localStorage.getItem("tgl_rag_user");
    if (storedUser) {
      return {
        token: null,
        user: JSON.parse(storedUser),
      };
    }
  } catch (err) {
    console.warn("Failed to restore cached user session:", err);
  }
  return { user: null, token: null };
};

const initialSession = getInitialAuth();

const initialState: AuthState = {
  user: initialSession.user,
  token: null,
  isAuthenticated: !!initialSession.user,
  isInitialized: false,
};

export const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    initializeAuth: (state) => {
      const session = getInitialAuth();
      state.user = session.user;
      state.token = null;
      state.isAuthenticated = !!session.user;
      state.isInitialized = true;
    },
    setCredentials: (
      state,
      action: PayloadAction<{ user: User; token?: string }>
    ) => {
      state.user = action.payload.user;
      state.token = action.payload.token || null;
      state.isAuthenticated = true;
      state.isInitialized = true;
      if (typeof window !== "undefined") {
        try {
          // Token is stored in HttpOnly cookie; store only user profile for UI cache
          localStorage.removeItem("tgl_rag_token");
          localStorage.setItem("tgl_rag_user", JSON.stringify(action.payload.user));
        } catch (err) {
          console.warn("Failed to persist user profile cache:", err);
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
          localStorage.removeItem("ragapp_active_project_id");
          localStorage.removeItem("rag_active_user_id");
          sessionStorage.removeItem("tgl_rag_token");
          sessionStorage.removeItem("tgl_rag_user");
        } catch (err) {
          console.warn("Failed to clear auth session:", err);
        }
      }
    },
  },
});

export const { initializeAuth, setCredentials, logout } = authSlice.actions;
export default authSlice.reducer;
