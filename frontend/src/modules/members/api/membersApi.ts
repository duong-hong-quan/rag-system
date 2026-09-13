const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL !== undefined && process.env.NEXT_PUBLIC_API_BASE_URL !== ""
    ? process.env.NEXT_PUBLIC_API_BASE_URL
    : typeof window !== "undefined" && window.location.port === "3000" && !window.location.hostname.includes("backend")
    ? ""
    : "http://localhost:8000";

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

export async function deleteProjectMember(projectId: string, memberId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/members/${memberId}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    throw new Error(`Failed to delete project member: ${response.status}`);
  }
}
