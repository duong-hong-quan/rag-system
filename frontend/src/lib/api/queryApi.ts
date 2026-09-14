import type { FeedbackVerdictRequest, QueryResponse } from "@/types/api";
import { API_BASE_URL } from "@/modules/shared/api/config";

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

