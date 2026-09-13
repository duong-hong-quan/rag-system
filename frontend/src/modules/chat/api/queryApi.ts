import type { FeedbackVerdictRequest, QueryResponse } from "@/modules/shared/types/api";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL !== undefined && process.env.NEXT_PUBLIC_API_BASE_URL !== ""
    ? process.env.NEXT_PUBLIC_API_BASE_URL
    : typeof window !== "undefined" && window.location.port === "3000" && !window.location.hostname.includes("backend")
    ? ""
    : "http://localhost:8000";

export interface StreamCallbacks {
  onStage?: (stage: string, message: string) => void;
  onToken?: (token: string) => void;
  onDone?: (response: QueryResponse) => void;
  onError?: (error: Error) => void;
}

export async function runQuery(
  query: string,
  conversationId?: string,
  projectId?: string,
  userId?: string,
  accessTags?: string[]
): Promise<QueryResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-user-id": userId || "demo-user",
  };
  if (accessTags && accessTags.length > 0) {
    headers["x-access-tags"] = accessTags.join(",");
  }

  const response = await fetch(`${API_BASE_URL}/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, conversation_id: conversationId, project_id: projectId }),
  });
  if (!response.ok) throw new Error(`Query failed: ${response.status}`);
  return response.json();
}

export async function runQueryStream(
  query: string,
  callbacks: StreamCallbacks,
  conversationId?: string,
  projectId?: string,
  userId?: string,
  accessTags?: string[]
): Promise<void> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-user-id": userId || "demo-user",
  };
  if (accessTags && accessTags.length > 0) {
    headers["x-access-tags"] = accessTags.join(",");
  }

  const response = await fetch(`${API_BASE_URL}/query/stream`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, conversation_id: conversationId, project_id: projectId }),
  });

  if (!response.ok) {
    throw new Error(`Stream query failed: ${response.status}`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("ReadableStream not supported");
  }

  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr) continue;

      try {
        const event = JSON.parse(jsonStr);
        if (event.type === "stage") {
          callbacks.onStage?.(event.stage, event.message);
        } else if (event.type === "token") {
          callbacks.onToken?.(event.content);
        } else if (event.type === "done") {
          callbacks.onDone?.(event as QueryResponse);
        }
      } catch (err) {
        console.warn("Failed to parse SSE event:", err, jsonStr);
      }
    }
  }
}

export async function submitFeedback(request: FeedbackVerdictRequest): Promise<void> {
  await fetch(`${API_BASE_URL}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}

