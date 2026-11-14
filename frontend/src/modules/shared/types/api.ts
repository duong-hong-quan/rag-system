/**
 * Hand-written mirror of backend/src/ragapp/api/schemas/*.py. This is the
 * shared contract referenced in the implementation plan §4 ("Shared
 * Citation schema") — regenerate via `openapi-typescript` against
 * docs/openapi/openapi.json once the backend schema stabilizes, instead of
 * hand-editing both sides independently.
 */

// ---- Citation v2 (mirror of backend/src/ragapp/modules/citations/) ----

/** A rectangular cell range inside one worksheet (XLSX/CSV). */
export interface SheetLocator {
  kind: "sheet";
  sheet: string;
  /** A1 notation of the cited cells, e.g. "H13:R15". */
  range: string | null;
  row_start: number | null;
  row_end: number | null;
  /** A1 range of the header row the cited rows belong to, e.g. "H5:R5". */
  header_range: string | null;
  section_path: string[];
  /** Value of the item-number column ("No"/"STT") for the first cited row. */
  item_key: string | null;
}

/** A page span inside a paginated document (PDF). */
export interface PageLocator {
  kind: "page";
  page_start: number;
  page_end: number | null;
  /** Normalised [x0, y0, x1, y1] in 0..1 page coordinates, when known. */
  bbox: number[] | null;
}

/** A heading-scoped region of a flowing document (DOCX/Markdown/text/ticket). */
export interface SectionLocator {
  kind: "section";
  heading_path: string[];
  block_index: number | null;
  line_start: number | null;
  line_end: number | null;
}

/** An embedded image, optionally anchored to a sheet cell or a page. */
export interface ImageLocator {
  kind: "image";
  media_url: string;
  anchor_sheet: string | null;
  anchor_cell: string | null;
  anchor_page: number | null;
}

export type Locator = SheetLocator | PageLocator | SectionLocator | ImageLocator;

export type LocatorKind = Locator["kind"];

/** Structured table snippet so the UI never has to re-parse markdown. */
export interface TableData {
  headers: string[];
  rows: string[][];
  /** Original spreadsheet row numbers aligned with `rows` (null if unknown). */
  row_numbers: number[] | null;
}

export interface CitationDocument {
  /** Logical Document id (needed for /documents/{doc}/versions/{ver} routes). */
  document_id: string | null;
  /** Exact DocumentVersion whose chunk was cited. */
  version_id: string;
  title: string | null;
  file_name: string | null;
  source_format: string | null;
}

export type CitationFlag = "deprecated" | "low_confidence" | "legacy_locator";

export interface Citation {
  /** 2 for v2 citations; absent on messages persisted before v2. */
  schema_version?: number;
  marker_index: number;
  passage_id: string;
  /** v1 field: actually the DocumentVersion id. Prefer `document.version_id`. */
  document_id: string;
  snippet: string;
  access_tag: string;
  /** Already normalised to 0..1 by the backend. Never renormalise client-side. */
  score?: number | null;

  // ---- v1 flat metadata (kept for persisted messages) ----
  document_title?: string | null;
  file_name?: string | null;
  page_number?: number | null;
  sheet_name?: string | null;

  // ---- v2 canonical fields ----
  document?: CitationDocument | null;
  locator?: Locator | null;
  breadcrumb?: string[];
  snippet_table?: TableData | null;
  flags?: CitationFlag[];
}


export interface QueryResponse {
  query_id: string;
  conversation_id?: string;
  answer: string;
  citations: Citation[];
  abstained: boolean;
  confidence: number;
  cache_hit?: boolean;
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
  cache_hit?: boolean | null;
  error?: boolean | null;
  stage_timings_ms?: Record<string, number> | null;
  created_at: string;
  /**
   * Client-only: candidate sources received via the SSE `sources` event while
   * the answer is still streaming. Replaced by `citations` on `done`.
   */
  pending_sources?: Citation[] | null;
}

// ---- Sheet grid preview (GET /documents/{id}/versions/{ver}/sheet-grid) ----

/** 1-based inclusive cell rectangle. */
export interface CellRect {
  row_start: number;
  col_start: number;
  row_end: number;
  col_end: number;
}

export interface SheetGridColumn {
  index: number;
  letter: string;
  width: number | null;
}

export interface SheetGridCell {
  col: number;
  value: string;
}

export interface SheetGridRow {
  index: number;
  cells: SheetGridCell[];
}

export interface SheetGrid {
  sheet: string;
  range: string | null;
  window: CellRect;
  columns: SheetGridColumn[];
  rows: SheetGridRow[];
  merges: CellRect[];
  highlight: CellRect | null;
  header_row: number | null;
  truncated: boolean;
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
