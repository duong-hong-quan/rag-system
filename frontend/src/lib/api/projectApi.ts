import type { DocumentSummary, Project, ProjectCreateRequest } from "@/types/api";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL !== undefined && process.env.NEXT_PUBLIC_API_BASE_URL !== ""
    ? process.env.NEXT_PUBLIC_API_BASE_URL
    : typeof window !== "undefined" && window.location.port === "3000" && !window.location.hostname.includes("backend")
    ? ""
    : "http://localhost:8000";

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

