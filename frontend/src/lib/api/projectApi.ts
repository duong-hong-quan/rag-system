/**
 * Mock/live switch for projects (mirrors queryApi.ts's pattern).
 */

import {
  mockCreateProject,
  mockListProjectDocuments,
  mockListProjects,
} from "@/lib/mock/mockProjectApi";
import type { DocumentSummary, Project, ProjectCreateRequest } from "@/types/api";

const API_MODE = process.env.NEXT_PUBLIC_API_MODE ?? "mock";
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export async function createProject(request: ProjectCreateRequest): Promise<Project> {
  if (API_MODE === "mock") return mockCreateProject(request);

  const response = await fetch(`${API_BASE_URL}/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(`Create project failed: ${response.status}`);
  return response.json();
}

export async function listProjects(): Promise<Project[]> {
  if (API_MODE === "mock") return mockListProjects();

  const response = await fetch(`${API_BASE_URL}/projects`);
  if (!response.ok) throw new Error(`List projects failed: ${response.status}`);
  return response.json();
}

export async function listProjectDocuments(projectId: string): Promise<DocumentSummary[]> {
  if (API_MODE === "mock") return mockListProjectDocuments(projectId);

  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/documents`);
  if (!response.ok) throw new Error(`List documents failed: ${response.status}`);
  return response.json();
}
