import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Project } from "@/modules/shared/types/api";

interface ProjectState {
  projects: Project[];
  activeProjectId: string | null;
  loading: boolean;
  error: string | null;
}

const STORAGE_KEY = "ragapp_active_project_id";

function getStoredProjectId(): string | null {
  if (typeof window !== "undefined") {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  }
  return null;
}

function setStoredProjectId(id: string | null) {
  if (typeof window !== "undefined") {
    try {
      if (id) {
        localStorage.setItem(STORAGE_KEY, id);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }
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
      const stored = getStoredProjectId();
      const storedValid = stored && action.payload.some((p) => p.id === stored);

      if (storedValid) {
        state.activeProjectId = stored;
      } else if (!state.activeProjectId && action.payload.length > 0) {
        state.activeProjectId = action.payload[0]?.id || null;
        setStoredProjectId(state.activeProjectId);
      }
    },
    setActiveProjectId: (state, action: PayloadAction<string | null>) => {
      state.activeProjectId = action.payload;
      setStoredProjectId(action.payload);
    },
    addProject: (state, action: PayloadAction<Project>) => {
      state.projects.unshift(action.payload);
      state.activeProjectId = action.payload.id;
      setStoredProjectId(action.payload.id);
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
