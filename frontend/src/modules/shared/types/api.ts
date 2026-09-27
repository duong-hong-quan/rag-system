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
  document_title?: string | null;
  file_name?: string | null;
  page_number?: number | null;
  sheet_name?: string | null;
  score?: number | null;
}


export interface QueryResponse {
  query_id: string;
  conversation_id?: string;
  answer: string;
  citations: Citation[];
  abstained: boolean;
  confidence: number;
  stage_timings_ms: Record<string, number>;
}

export interface ConversationItem {
  id: string;
  title: string;
  user_id: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessageItem {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[] | null;
  abstained?: boolean | null;
  confidence?: number | null;
  stage_timings_ms?: Record<string, number> | null;
  created_at: string;
}

export interface ConversationDetail extends ConversationItem {
  messages: ChatMessageItem[];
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

export type IngestJobStatus = "pending" | "running" | "done" | "failed" | "cancelled";

export type IngestJobStage =
  | "queued"
  | "parsing"
  | "storage"
  | "chunking"
  | "embedding"
  | "indexing"
  | "completed"
  | "failed"
  | "cancelled";

export interface IngestAcceptedResponse {
  job_id: string;
  status: IngestJobStatus;
  stage?: IngestJobStage;
  progress?: number;
  message?: string;
  filename?: string;
  project_id?: string;
}

export interface IngestJobStatusResponse {
  job_id: string;
  status: IngestJobStatus;
  stage?: IngestJobStage;
  progress?: number;
  message?: string;
  filename?: string;
  project_id?: string;
  total_chunks?: number;
  chunks_processed?: number;
  document_id?: string | null;
  version_id?: string | null;
  error?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface IngestJobListResponse {
  jobs: IngestJobStatusResponse[];
  total: number;
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
}

export interface ProjectCreateRequest {
  name: string;
  description?: string;
}

/** One row per logical document — the "document history" list for a project. */
export interface DocumentSummary {
  id: string;
  title: string;
  version_count: number;
  latest_version_number: number | null;
  latest_access_tag: AccessTag | null;
  latest_uploaded_at: string | null;
}

export interface DocumentVersion {
  id: string;
  version_number: number;
  access_tag: AccessTag;
  original_filename: string;
  source_format: string;
  size_bytes: number;
  created_at: string;
}

export type FileDisposition = "inline" | "attachment";

export interface FileUrl {
  url: string;
  expires_in_seconds: number;
}
