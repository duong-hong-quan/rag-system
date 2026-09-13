import type { ConversationDetail, ConversationItem } from "@/modules/shared/types/api";

const API_MODE = process.env.NEXT_PUBLIC_API_MODE ?? "mock";
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

const HEADERS = {
  "Content-Type": "application/json",
  "x-user-id": "demo-user",
};

export async function listConversations(projectId?: string): Promise<ConversationItem[]> {
  if (API_MODE === "mock") return [];

  const url = projectId
    ? `${API_BASE_URL}/conversations?project_id=${encodeURIComponent(projectId)}`
    : `${API_BASE_URL}/conversations`;

  const response = await fetch(url, {
    headers: HEADERS,
  });
  if (!response.ok) throw new Error(`List conversations failed: ${response.status}`);
  return response.json();
}

export async function createConversation(
  title?: string,
  projectId?: string
): Promise<ConversationItem> {
  if (API_MODE === "mock") {
    const id = `conv-${Date.now()}`;
    return {
      id,
      title: title || "Cuộc trò chuyện mới",
      user_id: "demo-user",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }

  const response = await fetch(`${API_BASE_URL}/conversations`, {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify({ title, project_id: projectId }),
  });
  if (!response.ok) throw new Error(`Create conversation failed: ${response.status}`);
  return response.json();
}

export async function getConversation(id: string): Promise<ConversationDetail> {
  if (API_MODE === "mock") {
    return {
      id,
      title: "Conversation",
      user_id: "demo-user",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      messages: [],
    };
  }

  const response = await fetch(`${API_BASE_URL}/conversations/${id}`, {
    headers: HEADERS,
  });
  if (!response.ok) throw new Error(`Get conversation failed: ${response.status}`);
  return response.json();
}

export async function deleteConversation(id: string): Promise<void> {
  if (API_MODE === "mock") return;

  const response = await fetch(`${API_BASE_URL}/conversations/${id}`, {
    method: "DELETE",
    headers: HEADERS,
  });
  if (!response.ok) throw new Error(`Delete conversation failed: ${response.status}`);
}
