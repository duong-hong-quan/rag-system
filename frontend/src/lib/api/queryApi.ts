/**
 * Mock/live switch (implementation plan §3d step 14). Every chat component
 * imports `runQuery` from here, never the mock or live client directly, so
 * flipping NEXT_PUBLIC_API_MODE is the only thing that changes behavior.
 */

import { mockRunQuery } from "@/lib/mock/mockQueryApi";
import type { FeedbackVerdictRequest, QueryResponse } from "@/types/api";

const API_MODE = process.env.NEXT_PUBLIC_API_MODE ?? "mock";
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export async function runQuery(
  query: string,
  conversationId?: string,
  projectId?: string
): Promise<QueryResponse> {
  if (API_MODE === "mock") return mockRunQuery(query);

  const response = await fetch(`${API_BASE_URL}/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-user-id": "demo-user" },
    body: JSON.stringify({ query, conversation_id: conversationId, project_id: projectId }),
  });
  if (!response.ok) throw new Error(`Query failed: ${response.status}`);
  return response.json();
}

export async function submitFeedback(request: FeedbackVerdictRequest): Promise<void> {
  if (API_MODE === "mock") return;

  await fetch(`${API_BASE_URL}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}
