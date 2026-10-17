import type { DocumentSummary, Project, ProjectCreateRequest } from "@/modules/shared/types/api";
import { API_BASE_URL } from "@/modules/shared/api/config";

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("tgl_rag_token");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }
  return headers;
}

export async function createProject(request: ProjectCreateRequest): Promise<Project> {
  const response = await fetch(`${API_BASE_URL}/projects`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Create project failed: ${response.status}`);
  }
  return response.json();
}

export async function listProjects(): Promise<Project[]> {
  const response = await fetch(`${API_BASE_URL}/projects`, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) throw new Error(`List projects failed: ${response.status}`);
  return response.json();
}

export async function deleteProject(projectId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Delete project failed: ${response.status}`);
  }
}

export async function listProjectDocuments(projectId: string): Promise<DocumentSummary[]> {
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/documents`, {
    headers: getAuthHeaders(),
  });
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
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/stats`, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) throw new Error(`Get project stats failed: ${response.status}`);
  return response.json();
}

export async function getGlobalStats(): Promise<ProjectStats> {
  const response = await fetch(`${API_BASE_URL}/projects/stats/summary`, {
    headers: getAuthHeaders(),
  });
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
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/my-permissions`, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Get permissions failed: ${response.status}`);
  }
  return response.json();
}
