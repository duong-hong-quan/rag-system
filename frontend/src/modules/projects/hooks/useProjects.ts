import { useCallback, useEffect } from "react";
import i18n from "@/modules/shared/i18n/i18n";
import { useAppDispatch, useAppSelector } from "@/modules/shared/store/store";
import {
  addProject,
  setActiveProjectId,
  setProjectError,
  setProjectLoading,
  setProjects,
} from "@/modules/projects/store/projectSlice";
import { createProject, listProjects } from "@/modules/projects/api/projectApi";
import type { Project, ProjectCreateRequest } from "@/modules/shared/types/api";

let inflightProjectsRequest: Promise<Project[]> | null = null;

export function useProjects() {
  const dispatch = useAppDispatch();
  const { projects, activeProjectId, initialized, loading, error } = useAppSelector(
    (state) => state.project
  );

  const fetchProjects = useCallback(async () => {
    if (inflightProjectsRequest) {
      return inflightProjectsRequest;
    }
    dispatch(setProjectLoading(true));
    dispatch(setProjectError(null));
    inflightProjectsRequest = listProjects()
      .then((list) => {
        dispatch(setProjects(list));
        return list;
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : "Failed to list projects";
        dispatch(setProjectError(msg));
        return [];
      })
      .finally(() => {
        inflightProjectsRequest = null;
        dispatch(setProjectLoading(false));
      });
    return inflightProjectsRequest;
  }, [dispatch]);

  useEffect(() => {
    if (!initialized && !inflightProjectsRequest) {
      void fetchProjects();
    }
  }, [initialized, fetchProjects]);

  const createNewProject = async (data: ProjectCreateRequest) => {
    dispatch(setProjectLoading(true));
    try {
      const newProj = await createProject(data);
      dispatch(addProject(newProj));
      return newProj;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create project";
      dispatch(setProjectError(msg));
      throw err;
    } finally {
      dispatch(setProjectLoading(false));
    }
  };

  const switchProject = (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    dispatch(setActiveProjectId(projectId));
    if (target && typeof window !== "undefined") {
      import("antd").then(({ message }) => {
        message.info({
          content: i18n.t("topbar.project_switched", {
            name: target.name,
            defaultValue: `Đã chuyển sang dự án: ${target.name}`,
          }),
          key: "project-switch-toast",
          duration: 2,
        });
      });
    }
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
