import { useEffect } from "react";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import {
  addProject,
  setActiveProjectId,
  setProjectError,
  setProjectLoading,
  setProjects,
} from "@/modules/projects/store/projectSlice";
import { createProject, listProjects } from "@/modules/projects/api/projectApi";
import type { ProjectCreateRequest } from "@/modules/shared/types/api";

export function useProjects() {
  const dispatch = useAppDispatch();
  const { projects, activeProjectId, loading, error } = useAppSelector(
    (state) => state.project
  );

  const fetchProjects = async () => {
    dispatch(setProjectLoading(true));
    dispatch(setProjectError(null));
    try {
      const list = await listProjects();
      dispatch(setProjects(list));
    } catch (err: any) {
      dispatch(setProjectError(err.message || "Failed to list projects"));
    } finally {
      dispatch(setProjectLoading(false));
    }
  };

  useEffect(() => {
    fetchProjects();
  }, []);

  const createNewProject = async (data: ProjectCreateRequest) => {
    dispatch(setProjectLoading(true));
    try {
      const newProj = await createProject(data);
      dispatch(addProject(newProj));
      return newProj;
    } catch (err: any) {
      dispatch(setProjectError(err.message || "Failed to create project"));
      throw err;
    } finally {
      dispatch(setProjectLoading(false));
    }
  };

  const switchProject = (projectId: string) => {
    dispatch(setActiveProjectId(projectId));
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  return {
    projects,
    activeProjectId,
    activeProject,
    loading,
    error,
    fetchProjects,
    createNewProject,
    switchProject,
  };
}
