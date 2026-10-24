import { apiFetch } from "@/modules/shared/api/client";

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

export interface ProjectMemberBatchCreateInput {
  user_ids: string[];
  role?: string;
  tags?: string[];
}

export interface AvailableUser {
  id: string;
  email: string;
  name: string;
  department: string | null;
  avatar: string | null;
  system_role: string;
  is_member: boolean;
  current_role: string | null;
}

export interface AccessTagItem {
  id: string;
  project_id: string | null;
  name: string;
  description: string;
  color: string;
  is_custom: boolean;
  members_count: number;
  documents_count: number;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface AccessTagCreateInput {
  name: string;
  description: string;
  color?: string;
}

export async function listProjectMembers(projectId: string): Promise<ProjectMember[]> {
  const response = await apiFetch(`/projects/${projectId}/members`);
  if (!response.ok) {
    throw new Error(`Failed to list project members: ${response.status}`);
  }
  return response.json();
}

export async function createProjectMember(
  projectId: string,
  data: ProjectMemberCreateInput
): Promise<ProjectMember> {
  const response = await apiFetch(`/projects/${projectId}/members`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to create project member: ${response.status}`);
  }
  return response.json();
}

export async function createProjectMembersBatch(
  projectId: string,
  data: ProjectMemberBatchCreateInput
): Promise<ProjectMember[]> {
  const response = await apiFetch(`/projects/${projectId}/members/batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to add project members in batch: ${response.status}`);
  }
  return response.json();
}

export async function updateProjectMember(
  projectId: string,
  memberId: string,
  data: ProjectMemberCreateInput
): Promise<ProjectMember> {
  const response = await apiFetch(`/projects/${projectId}/members/${memberId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to update project member: ${response.status}`);
  }
  return response.json();
}

export async function syncProjectMembers(projectId: string): Promise<ProjectMember[]> {
  const response = await apiFetch(`/projects/${projectId}/members/sync`, {
    method: "POST",
  });
  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.detail || `Failed to sync members: ${response.status}`);
  }
  return response.json();
}

export async function deleteProjectMember(projectId: string, memberId: string): Promise<void> {
  const response = await apiFetch(`/projects/${projectId}/members/${memberId}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to delete project member: ${response.status}`);
  }
}

export async function getAvailableUsers(projectId: string): Promise<AvailableUser[]> {
  const response = await apiFetch(`/projects/${projectId}/available-users`);
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to fetch available users: ${response.status}`);
  }
  return response.json();
}

export async function listProjectTags(projectId: string): Promise<AccessTagItem[]> {
  const response = await apiFetch(`/projects/${projectId}/tags`);
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to list project tags: ${response.status}`);
  }
  return response.json();
}

export async function createProjectTag(
  projectId: string,
  data: AccessTagCreateInput
): Promise<AccessTagItem> {
  const response = await apiFetch(`/projects/${projectId}/tags`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to create access tag: ${response.status}`);
  }
  return response.json();
}

export async function deleteProjectTag(
  projectId: string,
  tagId: string
): Promise<void> {
  const response = await apiFetch(`/projects/${projectId}/tags/${tagId}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.detail || `Failed to delete access tag: ${response.status}`);
  }
}
