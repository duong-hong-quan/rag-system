import type { FeedbackVerdictRequest, QueryResponse } from "@/types/api";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL !== undefined && process.env.NEXT_PUBLIC_API_BASE_URL !== ""
    ? process.env.NEXT_PUBLIC_API_BASE_URL
    : typeof window !== "undefined" && window.location.port === "3000" && !window.location.hostname.includes("backend")
    ? ""
    : "http://localhost:8000";

export async function runQuery(
  query: string,
  conversationId?: string,
  projectId?: string
): Promise<QueryResponse> {
  const response = await fetch(`${API_BASE_URL}/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-user-id": "demo-user" },
    body: JSON.stringify({ query, conversation_id: conversationId, project_id: projectId }),
  });
  if (!response.ok) throw new Error(`Query failed: ${response.status}`);
  return response.json();
}

export async function submitFeedback(request: FeedbackVerdictRequest): Promise<void> {
  await fetch(`${API_BASE_URL}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}

