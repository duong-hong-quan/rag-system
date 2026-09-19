import { API_BASE_URL } from "@/modules/shared/api/config";

export interface ProjectMember {
  id: string;
  project_id: string;
  name: string;
  email: string;
  role: string;
  department: string;
  tags: string[];
  status: "active" | "inactive";
  created_at: string;
  last_active_at?: string | null;
}

export interface ProjectMemberCreateInput {
  name: string;
  email: string;
  role: string;
  department: string;
  tags: string[];
}

export async function listProjectMembers(projectId: string): Promise<ProjectMember[]> {
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/members`);
  if (!response.ok) {
    throw new Error(`Failed to list project members: ${response.status}`);
  }
  return response.json();
}

export async function createProjectMember(
  projectId: string,
  data: ProjectMemberCreateInput
): Promise<ProjectMember> {
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/members`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    throw new Error(`Failed to create project member: ${response.status}`);
  }
  return response.json();
}

export async function updateProjectMember(
  projectId: string,
  memberId: string,
  data: ProjectMemberCreateInput
): Promise<ProjectMember> {
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/members/${memberId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    throw new Error(`Failed to update project member: ${response.status}`);
  }
  return response.json();
}

export async function syncProjectMembers(projectId: string): Promise<ProjectMember[]> {
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/members/sync`, {
    method: "POST",
  });
  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.detail || `Failed to sync members: ${response.status}`);
  }
  return response.json();
}

export async function deleteProjectMember(projectId: string, memberId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/members/${memberId}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    throw new Error(`Failed to delete project member: ${response.status}`);
  }
}
