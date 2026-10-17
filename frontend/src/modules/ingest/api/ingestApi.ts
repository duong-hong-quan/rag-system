import type {
  AccessTag,
  IngestAcceptedResponse,
  IngestJobListResponse,
  IngestJobStatusResponse,
} from "@/modules/shared/types/api";
import { API_BASE_URL } from "@/modules/shared/api/config";

function getAuthHeaders(includeContentType = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeContentType) {
    headers["Content-Type"] = "application/json";
  }
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("tgl_rag_token");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }
  return headers;
}

export async function uploadDocument(
  file: File,
  projectId: string,
  accessTag: AccessTag,
  documentId: string | null,
): Promise<IngestAcceptedResponse> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("project_id", projectId);
  formData.append("access_tag", accessTag);
  if (documentId) formData.append("document_id", documentId);

  const response = await fetch(`${API_BASE_URL}/ingest`, {
    method: "POST",
    headers: getAuthHeaders(false),
    body: formData,
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `Ingest failed: ${response.status}`);
  }
  return response.json();
}

export async function getIngestStatus(jobId: string): Promise<IngestJobStatusResponse> {
  const response = await fetch(`${API_BASE_URL}/ingest/jobs/${jobId}`, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    // Fallback to legacy path if needed
    const fallbackRes = await fetch(`${API_BASE_URL}/ingest/${jobId}`, {
      headers: getAuthHeaders(),
    });
    if (!fallbackRes.ok) throw new Error(`Status check failed: ${fallbackRes.status}`);
    return fallbackRes.json();
  }
  return response.json();
}

export async function listProjectIngestJobs(projectId?: string): Promise<IngestJobListResponse> {
  const url = projectId
    ? `${API_BASE_URL}/ingest/jobs?project_id=${encodeURIComponent(projectId)}`
    : `${API_BASE_URL}/ingest/jobs`;
  const response = await fetch(url, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) throw new Error(`Failed to list jobs: ${response.status}`);
  return response.json();
}

export async function cancelIngestJob(jobId: string): Promise<{ status: string; job_id: string }> {
  const response = await fetch(`${API_BASE_URL}/ingest/jobs/${jobId}/cancel`, {
    method: "POST",
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `Failed to cancel job: ${response.status}`);
  }
  return response.json();
}

export async function reindexDocument(documentId: string): Promise<IngestAcceptedResponse> {
  const response = await fetch(`${API_BASE_URL}/documents/${documentId}/reindex`, {
    method: "POST",
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `Reindex failed: ${response.status}`);
  }
  return response.json();
}

export async function reindexAllDocuments(projectId?: string): Promise<IngestAcceptedResponse[]> {
  const url = projectId
    ? `${API_BASE_URL}/documents/reindex-all?project_id=${encodeURIComponent(projectId)}`
    : `${API_BASE_URL}/documents/reindex-all`;
  const response = await fetch(url, {
    method: "POST",
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `Reindex all failed: ${response.status}`);
  }
  return response.json();
}



