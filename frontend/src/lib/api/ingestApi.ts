/**
 * Mock/live switch for document ingestion (mirrors queryApi.ts's pattern) —
 * the upload form and job poller only ever import from here.
 */

import { mockGetIngestStatus, mockUploadDocument } from "@/lib/mock/mockIngestApi";
import type { AccessTag, IngestAcceptedResponse, IngestJobStatusResponse } from "@/types/api";

const API_MODE = process.env.NEXT_PUBLIC_API_MODE ?? "mock";
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export async function uploadDocument(
  file: File,
  projectId: string,
  accessTag: AccessTag,
  documentId: string | null,
): Promise<IngestAcceptedResponse> {
  if (API_MODE === "mock") return mockUploadDocument(file, projectId, accessTag, documentId);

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
  if (API_MODE === "mock") return mockGetIngestStatus(jobId);

  const response = await fetch(`${API_BASE_URL}/ingest/${jobId}`);
  if (!response.ok) throw new Error(`Status check failed: ${response.status}`);
  return response.json();
}
