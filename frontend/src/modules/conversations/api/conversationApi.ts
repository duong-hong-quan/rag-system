import type { ConversationDetail, ConversationItem } from "@/modules/shared/types/api";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL !== undefined && process.env.NEXT_PUBLIC_API_BASE_URL !== ""
    ? process.env.NEXT_PUBLIC_API_BASE_URL
    : typeof window !== "undefined" && window.location.port === "3000" && !window.location.hostname.includes("backend")
    ? ""
    : "http://localhost:8000";

function getAuthHeaders(userId?: string): Record<string, string> {
  const activeUser =
    userId ||
    (typeof window !== "undefined"
      ? localStorage.getItem("rag_active_user_id") || "demo-user"
      : "demo-user");
  return {
    "Content-Type": "application/json",
    "x-user-id": activeUser,
  };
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

