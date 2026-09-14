import type { DocumentSummary, Project, ProjectCreateRequest } from "@/types/api";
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

