import type { DocumentSummary, Project, ProjectCreateRequest } from "@/modules/shared/types/api";
import { apiFetch } from "@/modules/shared/api/client";

export async function createProject(request: ProjectCreateRequest): Promise<Project> {
  const response = await apiFetch("/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Create project failed: ${response.status}`);
  }
  return response.json();
}

export async function listProjects(): Promise<Project[]> {
  const response = await apiFetch("/projects");
  if (!response.ok) throw new Error(`List projects failed: ${response.status}`);
  return response.json();
}

export async function deleteProject(projectId: string): Promise<void> {
  const response = await apiFetch(`/projects/${projectId}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Delete project failed: ${response.status}`);
  }
}

export async function listProjectDocuments(projectId: string): Promise<DocumentSummary[]> {
  const response = await apiFetch(`/projects/${projectId}/documents`);
  if (!response.ok) throw new Error(`List documents failed: ${response.status}`);
  return response.json();
}

export interface ProjectStats {
  project_id?: string | null;
  total_documents: number;
  total_chunks: number;
  total_members: number;
}

export async function getProjectStats(projectId: string): Promise<ProjectStats> {
  const response = await apiFetch(`/projects/${projectId}/stats`);
  if (!response.ok) throw new Error(`Get project stats failed: ${response.status}`);
  return response.json();
}

export async function getGlobalStats(): Promise<ProjectStats> {
  const response = await apiFetch("/projects/stats/summary");
  if (!response.ok) throw new Error(`Get global stats failed: ${response.status}`);
  return response.json();
}

export interface ProjectPermissionsResponse {
  project_id: string;
  role: string;
  actions: string[];
}

export async function getMyProjectPermissions(
  projectId: string
): Promise<ProjectPermissionsResponse> {
  const response = await apiFetch(`/projects/${projectId}/my-permissions`);
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Get permissions failed: ${response.status}`);
  }
  return response.json();
}
