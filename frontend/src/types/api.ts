/**
 * Hand-written mirror of backend/src/ragapp/api/schemas/*.py. This is the
 * shared contract referenced in the implementation plan §4 ("Shared
 * Citation schema") — regenerate via `openapi-typescript` against
 * docs/openapi/openapi.json once the backend schema stabilizes, instead of
 * hand-editing both sides independently.
 */

export interface Citation {
  marker_index: number;
  passage_id: string;
  document_id: string;
  snippet: string;
  access_tag: string;
}

export interface QueryResponse {
  query_id: string;
  answer: string;
  citations: Citation[];
  abstained: boolean;
  confidence: number;
  stage_timings_ms: Record<string, number>;
}

export interface FeedbackVerdictRequest {
  query_id: string;
  verdict: "accept" | "reject";
  comment?: string;
}

export type ExportFormat = "markdown" | "json";

export interface ConversationTurn {
  id: string;
  query: string;
  response: QueryResponse;
}

export type AccessTag = "public" | "internal" | "confidential";

export type IngestJobStatus = "pending" | "running" | "done" | "failed";

export interface IngestAcceptedResponse {
  job_id: string;
  status: IngestJobStatus;
}

export interface IngestJobStatusResponse {
  job_id: string;
  status: IngestJobStatus;
  document_id?: string | null;
  error?: string | null;
}
