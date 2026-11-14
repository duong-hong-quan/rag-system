import i18n from "@/modules/shared/i18n/i18n";
import type { Citation, FeedbackVerdictRequest, QueryResponse } from "@/modules/shared/types/api";
import { apiFetch } from "@/modules/shared/api/client";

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
  onDone?: (response: QueryResponse) => void | Promise<void>;
  onError?: (error: Error) => void;
}

function isStreamEvent(value: unknown): value is StreamEvent {
  if (typeof value !== "object" || value === null) return false;
  const type = (value as { type?: unknown }).type;
  return type === "stage" || type === "sources" || type === "token" || type === "done";
}

async function dispatchStreamEvent(event: StreamEvent, callbacks: StreamCallbacks): Promise<void> {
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
      await callbacks.onDone?.(response);
      break;
    }
  }
}

async function processSseFrame(rawFrame: string, callbacks: StreamCallbacks): Promise<void> {
  const dataLines = rawFrame
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim());

  if (dataLines.length === 0) return;
  const jsonStr = dataLines.join("\n").trim();
  if (!jsonStr || jsonStr === "[DONE]") return;

  try {
    const parsed: unknown = JSON.parse(jsonStr);
    if (isStreamEvent(parsed)) {
      await dispatchStreamEvent(parsed, callbacks);
    }
  } catch (err) {
    console.warn("Failed to parse SSE event:", err, jsonStr);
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

  const response = await apiFetch("/query", {
    method: "POST",
    headers,
    body: JSON.stringify({ query, conversation_id: conversationId, project_id: projectId }),
  });
  if (!response.ok) {
    let errorDetail = i18n.t("playground.query_http_error", {
      status: response.status,
      defaultValue: `Truy vấn thất bại (HTTP ${response.status})`,
    });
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

  const response = await apiFetch("/query/stream", {
    method: "POST",
    headers,
    signal,
    body: JSON.stringify({ query, conversation_id: conversationId, project_id: projectId }),
  });

  if (!response.ok) {
    let errorDetail = i18n.t("playground.query_http_error", {
      status: response.status,
      defaultValue: `Truy vấn thất bại (HTTP ${response.status})`,
    });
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
    if (done) {
      buffer += decoder.decode();
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() ?? "";

    for (const frame of frames) {
      if (frame.trim()) {
        await processSseFrame(frame, callbacks);
      }
    }
  }

  if (buffer.trim()) {
    await processSseFrame(buffer, callbacks);
  }
}

export async function submitFeedback(request: FeedbackVerdictRequest): Promise<void> {
  const response = await apiFetch("/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    throw new Error(`Feedback failed with status ${response.status}`);
  }
}
