import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

interface UiState {
  language: "vi" | "en";
  createProjectModalOpen: boolean;
  sourcesDrawerOpen: boolean;
  mobileSidebarOpen: boolean;
}

const initialState: UiState = {
  language: "vi",
  createProjectModalOpen: false,
  sourcesDrawerOpen: false,
  mobileSidebarOpen: false,
};

export const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    setLanguage: (state, action: PayloadAction<"vi" | "en">) => {
      state.language = action.payload;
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
  },
});

export const {
  setLanguage,
  setCreateProjectModalOpen,
  setSourcesDrawerOpen,
  setMobileSidebarOpen,
  toggleMobileSidebar,
} = uiSlice.actions;

export default uiSlice.reducer;
