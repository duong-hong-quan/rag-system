import type { DocumentVersion, FileDisposition, FileUrl, SheetGrid } from "@/modules/shared/types/api";
import { API_BASE_URL } from "@/modules/shared/api/config";

export async function listVersions(documentId: string): Promise<DocumentVersion[]> {
  const response = await fetch(`${API_BASE_URL}/documents/${documentId}/versions`, {
    headers: authHeaders(),
  });
  if (!response.ok) throw new HttpError(`List versions failed: ${response.status}`, response.status);
  return response.json();
}

export async function getVersionUrl(
  documentId: string,
  versionId: string,
  disposition: FileDisposition,
  format?: "original" | "pdf",
): Promise<FileUrl> {
  const query = new URLSearchParams({ disposition });
  if (format) query.set("format", format);
  const response = await fetch(
    `${API_BASE_URL}/documents/${documentId}/versions/${versionId}/url?${query.toString()}`,
    { headers: authHeaders() },
  );
  if (!response.ok) throw new HttpError(`Get file URL failed: ${response.status}`, response.status);
  return response.json();
}

export async function deleteDocument(documentId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/documents/${documentId}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new HttpError(errorData.detail || `Delete document failed: ${response.status}`, response.status);
  }
}

export async function deleteDocumentVersion(documentId: string, versionId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/documents/${documentId}/versions/${versionId}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new HttpError(errorData.detail || `Delete document version failed: ${response.status}`, response.status);
  }
}

export interface DocumentCatalogItem {
  id: string;
  project_id: string;
  project_name: string;
  title: string;
  version_count: number;
  latest_version_number: number | null;
  latest_access_tag: string | null;
  size_bytes?: number | null;
  latest_uploaded_at?: string | null;
}

export async function getSystemDocumentsCatalog(): Promise<DocumentCatalogItem[]> {
  const response = await fetch(`${API_BASE_URL}/projects/documents/system-catalog`, {
    headers: authHeaders(),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new HttpError(errorData.detail || `Get catalog failed: ${response.status}`, response.status);
  }
  return response.json();
}

export async function importDocumentsToProject(
  projectId: string,
  documentIds: string[]
): Promise<any[]> {
  const response = await fetch(`${API_BASE_URL}/projects/${projectId}/documents/import`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ document_ids: documentIds }),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new HttpError(errorData.detail || `Import documents failed: ${response.status}`, response.status);
  }
  return response.json();
}


/** Error carrying the HTTP status so callers can map it to a localized message. */
export class HttpError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("tgl_rag_token");
    if (token) headers["Authorization"] = `Bearer ${token}`;
    headers["x-user-id"] = localStorage.getItem("rag_active_user_id") || "demo-user";
  }
  return headers;
}

/** Excel-like cell window around a cited range (see SheetPreview). */
export async function getSheetGrid(
  documentId: string,
  versionId: string,
  sheet: string,
  range?: string | null,
  padding?: number,
  headerRange?: string | null,
  signal?: AbortSignal,
): Promise<SheetGrid> {
  const params = new URLSearchParams({ sheet });
  if (range) params.set("range", range);
  if (padding != null) params.set("padding", String(padding));
  if (headerRange) params.set("header_range", headerRange);
  const response = await fetch(
    `${API_BASE_URL}/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/sheet-grid?${params.toString()}`,
    { headers: authHeaders(), signal },
  );
  if (!response.ok) throw new HttpError(`Sheet grid failed: ${response.status}`, response.status);
  return response.json();
}

/** Raw bytes of a document version, streamed inline through the API gateway. */
export async function getVersionFileBytes(
  documentId: string,
  versionId: string,
  signal?: AbortSignal,
  format?: "original" | "pdf",
): Promise<ArrayBuffer> {
  const query = new URLSearchParams({ disposition: "inline" });
  if (format) query.set("format", format);
  const response = await fetch(
    `${API_BASE_URL}/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/file?${query.toString()}`,
    { headers: authHeaders(), signal },
  );
  if (!response.ok) throw new HttpError(`Get file failed: ${response.status}`, response.status);
  return response.arrayBuffer();
}
