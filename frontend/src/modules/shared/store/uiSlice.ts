import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

interface UiState {
  language: "vi" | "en";
  createProjectModalOpen: boolean;
  sourcesDrawerOpen: boolean;
}

const initialState: UiState = {
  language: "vi",
  createProjectModalOpen: false,
  sourcesDrawerOpen: false,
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
  },
});

export const { setLanguage, setCreateProjectModalOpen, setSourcesDrawerOpen } =
  uiSlice.actions;

export default uiSlice.reducer;
