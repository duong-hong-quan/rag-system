import type { AccessTag, IngestAcceptedResponse, IngestJobStatusResponse } from "@/modules/shared/types/api";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL !== undefined && process.env.NEXT_PUBLIC_API_BASE_URL !== ""
    ? process.env.NEXT_PUBLIC_API_BASE_URL
    : typeof window !== "undefined" && window.location.port === "3000" && !window.location.hostname.includes("backend")
    ? ""
    : "http://localhost:8000";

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

  const response = await fetch(`${API_BASE_URL}/ingest`, { method: "POST", body: formData });
  if (!response.ok) throw new Error(`Ingest failed: ${response.status}`);
  return response.json();
}

export async function getIngestStatus(jobId: string): Promise<IngestJobStatusResponse> {
  const response = await fetch(`${API_BASE_URL}/ingest/${jobId}`);
  if (!response.ok) throw new Error(`Status check failed: ${response.status}`);
  return response.json();
}

