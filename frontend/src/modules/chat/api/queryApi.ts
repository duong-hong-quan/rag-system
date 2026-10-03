import type { Citation, FeedbackVerdictRequest, QueryResponse } from "@/modules/shared/types/api";
import { API_BASE_URL } from "@/modules/shared/api/config";

/** Server-sent events emitted by `POST /query/stream`. */
export type StreamEvent =
  | { type: "stage"; stage: string; message: string }
  /** Candidate sources (marker_index 1..N in prompt order), sent before any token. */
  | { type: "sources"; sources: Citation[] }
  | { type: "token"; content: string }
  | ({ type: "done" } & QueryResponse);

export interface StreamCallbacks {
  onStage?: (stage: string, message: string) => void;
  onSources?: (sources: Citation[]) => void;
  onToken?: (token: string) => void;
  onDone?: (response: QueryResponse) => void;
  onError?: (error: Error) => void;
}

function isStreamEvent(value: unknown): value is StreamEvent {
  if (typeof value !== "object" || value === null) return false;
  const type = (value as { type?: unknown }).type;
  return type === "stage" || type === "sources" || type === "token" || type === "done";
}

function dispatchStreamEvent(event: StreamEvent, callbacks: StreamCallbacks): void {
  switch (event.type) {
    case "stage":
      callbacks.onStage?.(event.stage, event.message);
      break;
    case "sources":
      callbacks.onSources?.(Array.isArray(event.sources) ? event.sources : []);
      break;
    case "token":
      callbacks.onToken?.(event.content);
      break;
    case "done": {
      const { type: _type, ...response } = event;
      void _type;
      callbacks.onDone?.(response);
      break;
    }
  }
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
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("tgl_rag_token");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${API_BASE_URL}/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, conversation_id: conversationId, project_id: projectId }),
  });
  if (!response.ok) {
    let errorDetail = `Truy vấn thất bại: mã lỗi ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson.detail) errorDetail = errJson.detail;
    } catch {
      // fallback
    }
    throw new Error(errorDetail);
  }
  return response.json();
}

export async function runQueryStream(
  query: string,
  callbacks: StreamCallbacks,
  conversationId?: string,
  projectId?: string,
  userId?: string,
  accessTags?: string[],
  signal?: AbortSignal
): Promise<void> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-user-id": userId || "demo-user",
  };
  if (accessTags && accessTags.length > 0) {
    headers["x-access-tags"] = accessTags.join(",");
  }
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("tgl_rag_token");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${API_BASE_URL}/query/stream`, {
    method: "POST",
    headers,
    signal,
    body: JSON.stringify({ query, conversation_id: conversationId, project_id: projectId }),
  });

  if (!response.ok) {
    let errorDetail = `Truy vấn trực tiếp thất bại: mã lỗi ${response.status}`;
    try {
      const errJson = await response.json();
      if (errJson.detail) errorDetail = errJson.detail;
    } catch {
      // fallback
    }
    throw new Error(errorDetail);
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
        const parsed: unknown = JSON.parse(jsonStr);
        if (isStreamEvent(parsed)) dispatchStreamEvent(parsed, callbacks);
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

