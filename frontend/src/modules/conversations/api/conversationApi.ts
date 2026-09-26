import type { ConversationDetail, ConversationItem } from "@/modules/shared/types/api";
import { API_BASE_URL } from "@/modules/shared/api/config";

function getAuthHeaders(userId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("tgl_rag_token");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }
  const activeUser =
    userId ||
    (typeof window !== "undefined"
      ? localStorage.getItem("rag_active_user_id") || "demo-user"
      : "demo-user");
  headers["x-user-id"] = activeUser;
  return headers;
}

export async function listConversations(
  projectId?: string,
  userId?: string
): Promise<ConversationItem[]> {
  const url = projectId
    ? `${API_BASE_URL}/conversations?project_id=${encodeURIComponent(projectId)}`
    : `${API_BASE_URL}/conversations`;

  const response = await fetch(url, {
    headers: getAuthHeaders(userId),
  });
  if (!response.ok) {
    console.warn(`List conversations returned status ${response.status}`);
    return [];
  }
  return response.json();
}

export async function createConversation(
  title?: string,
  projectId?: string,
  userId?: string
): Promise<ConversationItem> {
  const response = await fetch(`${API_BASE_URL}/conversations`, {
    method: "POST",
    headers: getAuthHeaders(userId),
    body: JSON.stringify({ title, project_id: projectId }),
  });
  if (!response.ok) throw new Error(`Create conversation failed: ${response.status}`);
  return response.json();
}

export async function getConversation(
  id: string,
  userId?: string
): Promise<ConversationDetail | null> {
  const response = await fetch(`${API_BASE_URL}/conversations/${id}`, {
    headers: getAuthHeaders(userId),
  });
  if (!response.ok) {
    if (response.status === 404) {
      console.warn(`Conversation ${id} not found (404)`);
      return null;
    }
    throw new Error(`Get conversation failed: ${response.status}`);
  }
  return response.json();
}

export async function deleteConversation(id: string, userId?: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/conversations/${id}`, {
    method: "DELETE",
    headers: getAuthHeaders(userId),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Delete conversation failed: ${response.status}`);
  }
}

