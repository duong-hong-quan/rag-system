/**
 * Mock/live switch for document version history + file URLs.
 */

import { mockGetVersionUrl, mockListVersions } from "@/lib/mock/mockDocumentApi";
import type { DocumentVersion, FileDisposition, FileUrl } from "@/types/api";

const API_MODE = process.env.NEXT_PUBLIC_API_MODE ?? "mock";
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export async function listVersions(documentId: string): Promise<DocumentVersion[]> {
  if (API_MODE === "mock") return mockListVersions(documentId);

  const response = await fetch(`${API_BASE_URL}/documents/${documentId}/versions`);
  if (!response.ok) throw new Error(`List versions failed: ${response.status}`);
  return response.json();
}

export async function getVersionUrl(
  documentId: string,
  versionId: string,
  disposition: FileDisposition,
): Promise<FileUrl> {
  if (API_MODE === "mock") return mockGetVersionUrl(documentId, versionId, disposition);

  const response = await fetch(
    `${API_BASE_URL}/documents/${documentId}/versions/${versionId}/url?disposition=${disposition}`,
  );
  if (!response.ok) throw new Error(`Get file URL failed: ${response.status}`);
  return response.json();
}
