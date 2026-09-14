import type { DocumentSummary, Project, ProjectCreateRequest } from "@/modules/shared/types/api";
import { API_BASE_URL } from "@/modules/shared/api/config";

export async function createProject(request: ProjectCreateRequest): Promise<Project> {
  const response = await fetch(`${API_BASE_URL}/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(`Create project failed: ${response.status}`);
  return response.json();
}

export async function listProjects(): Promise<Project[]> {
  const response = await fetch(`${API_BASE_URL}/projects`);
  if (!response.ok) throw new Error(`List projects failed: ${response.status}`);
  return response.json();
}

export async function listProjectDocuments(projectId: string): Promise<DocumentSummary[]> {
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/documents`);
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
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/stats`);
  if (!response.ok) throw new Error(`Get project stats failed: ${response.status}`);
  return response.json();
}

export async function getGlobalStats(): Promise<ProjectStats> {
  const response = await fetch(`${API_BASE_URL}/projects/stats/summary`);
  if (!response.ok) throw new Error(`Get global stats failed: ${response.status}`);
  return response.json();
}

