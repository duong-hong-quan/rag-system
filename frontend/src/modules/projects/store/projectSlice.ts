import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Project } from "@/types/api";

interface ProjectState {
  projects: Project[];
  activeProjectId: string | null;
  loading: boolean;
  error: string | null;
}

const initialState: ProjectState = {
  projects: [],
  activeProjectId: null,
  loading: false,
  error: null,
};

export const projectSlice = createSlice({
  name: "project",
  initialState,
  reducers: {
    setProjects: (state, action: PayloadAction<Project[]>) => {
      state.projects = action.payload;
      if (!state.activeProjectId && action.payload.length > 0) {
        state.activeProjectId = action.payload[0]?.id || null;
      }
    },
    setActiveProjectId: (state, action: PayloadAction<string | null>) => {
      state.activeProjectId = action.payload;
    },
    addProject: (state, action: PayloadAction<Project>) => {
      state.projects.unshift(action.payload);
      state.activeProjectId = action.payload.id;
    },
    setProjectLoading: (state, action: PayloadAction<boolean>) => {
      state.loading = action.payload;
    },
    setProjectError: (state, action: PayloadAction<string | null>) => {
      state.error = action.payload;
    },
  },
});

export const {
  setProjects,
  setActiveProjectId,
  addProject,
  setProjectLoading,
  setProjectError,
} = projectSlice.actions;

export default projectSlice.reducer;
