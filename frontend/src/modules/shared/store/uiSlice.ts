import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { AuthConfig } from "@/modules/auth/types";

export const LANGUAGE_STORAGE_KEY = "ragapp-lang";

interface UiState {
  language: "vi" | "en";
  createProjectModalOpen: boolean;
  sourcesDrawerOpen: boolean;
  mobileSidebarOpen: boolean;
  isAppReady: boolean;
  systemConfig: AuthConfig | null;
}

const initialState: UiState = {
  language: "vi",
  createProjectModalOpen: false,
  sourcesDrawerOpen: false,
  mobileSidebarOpen: false,
  isAppReady: false,
  systemConfig: null,
};

export const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    setLanguage: (state, action: PayloadAction<"vi" | "en">) => {
      state.language = action.payload;
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(LANGUAGE_STORAGE_KEY, action.payload);
        } catch {
          // Ignore storage errors
        }
      }
    },
    setCreateProjectModalOpen: (state, action: PayloadAction<boolean>) => {
      state.createProjectModalOpen = action.payload;
    },
    setSourcesDrawerOpen: (state, action: PayloadAction<boolean>) => {
      state.sourcesDrawerOpen = action.payload;
    },
    setMobileSidebarOpen: (state, action: PayloadAction<boolean>) => {
      state.mobileSidebarOpen = action.payload;
    },
    toggleMobileSidebar: (state) => {
      state.mobileSidebarOpen = !state.mobileSidebarOpen;
    },
    setAppReady: (state, action: PayloadAction<boolean>) => {
      state.isAppReady = action.payload;
    },
    setSystemConfig: (state, action: PayloadAction<AuthConfig>) => {
      state.systemConfig = action.payload;
    },
  },
});

export const {
  setLanguage,
  setCreateProjectModalOpen,
  setSourcesDrawerOpen,
  setMobileSidebarOpen,
  toggleMobileSidebar,
  setAppReady,
  setSystemConfig,
} = uiSlice.actions;

export default uiSlice.reducer;
