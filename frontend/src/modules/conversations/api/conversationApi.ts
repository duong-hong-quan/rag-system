import type { ConversationDetail, ConversationItem } from "@/modules/shared/types/api";
import { apiFetch } from "@/modules/shared/api/client";

function getRequestHeaders(userId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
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
  const endpoint = projectId
    ? `/conversations?project_id=${encodeURIComponent(projectId)}`
    : `/conversations`;

  const response = await apiFetch(endpoint, {
    headers: getRequestHeaders(userId),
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
  const response = await apiFetch("/conversations", {
    method: "POST",
    headers: getRequestHeaders(userId),
    body: JSON.stringify({ title, project_id: projectId }),
  });
  if (!response.ok) throw new Error(`Create conversation failed: ${response.status}`);
  return response.json();
}

export async function getConversation(
  id: string,
  userId?: string
): Promise<ConversationDetail | null> {
  const response = await apiFetch(`/conversations/${id}`, {
    headers: getRequestHeaders(userId),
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
  const response = await apiFetch(`/conversations/${id}`, {
    method: "DELETE",
    headers: getRequestHeaders(userId),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Delete conversation failed: ${response.status}`);
  }
}
