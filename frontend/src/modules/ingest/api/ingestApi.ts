import type {
  IngestAcceptedResponse,
  IngestJobListResponse,
  IngestJobStatusResponse,
} from "@/modules/shared/types/api";
import { apiFetch } from "@/modules/shared/api/client";

export async function uploadDocument(
  file: File,
  projectId: string,
  accessTag: string,
  documentId: string | null,
): Promise<IngestAcceptedResponse> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("project_id", projectId);
  formData.append("access_tag", accessTag);
  if (documentId) formData.append("document_id", documentId);

  const response = await apiFetch("/ingest", {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `Ingest failed: ${response.status}`);
  }
  return response.json();
}

export async function getIngestStatus(jobId: string): Promise<IngestJobStatusResponse> {
  const response = await apiFetch(`/ingest/jobs/${jobId}`);
  if (!response.ok) {
    // Fallback to legacy path if needed
    const fallbackRes = await apiFetch(`/ingest/${jobId}`);
    if (!fallbackRes.ok) throw new Error(`Status check failed: ${fallbackRes.status}`);
    return fallbackRes.json();
  }
  return response.json();
}

export async function listProjectIngestJobs(projectId?: string): Promise<IngestJobListResponse> {
  const endpoint = projectId
    ? `/ingest/jobs?project_id=${encodeURIComponent(projectId)}`
    : `/ingest/jobs`;
  const response = await apiFetch(endpoint);
  if (!response.ok) throw new Error(`Failed to list jobs: ${response.status}`);
  return response.json();
}

export async function cancelIngestJob(jobId: string): Promise<{ status: string; job_id: string }> {
  const response = await apiFetch(`/ingest/jobs/${jobId}/cancel`, {
    method: "POST",
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `Failed to cancel job: ${response.status}`);
  }
  return response.json();
}

export async function reindexDocument(documentId: string): Promise<IngestAcceptedResponse> {
  const response = await apiFetch(`/documents/${documentId}/reindex`, {
    method: "POST",
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `Reindex failed: ${response.status}`);
  }
  return response.json();
}

export async function reindexAllDocuments(projectId?: string): Promise<IngestAcceptedResponse[]> {
  const endpoint = projectId
    ? `/documents/reindex-all?project_id=${encodeURIComponent(projectId)}`
    : `/documents/reindex-all`;
  const response = await apiFetch(endpoint, {
    method: "POST",
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `Reindex all failed: ${response.status}`);
  }
  return response.json();
}
