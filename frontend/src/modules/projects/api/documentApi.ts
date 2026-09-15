import type { DocumentVersion, FileDisposition, FileUrl } from "@/modules/shared/types/api";
import { API_BASE_URL } from "@/modules/shared/api/config";

export async function listVersions(documentId: string): Promise<DocumentVersion[]> {
  const response = await fetch(`${API_BASE_URL}/documents/${documentId}/versions`);
  if (!response.ok) throw new Error(`List versions failed: ${response.status}`);
  return response.json();
}

export async function getVersionUrl(
  documentId: string,
  versionId: string,
  disposition: FileDisposition,
): Promise<FileUrl> {
  const response = await fetch(
    `${API_BASE_URL}/documents/${documentId}/versions/${versionId}/url?disposition=${disposition}`,
  );
  if (!response.ok) throw new Error(`Get file URL failed: ${response.status}`);
  return response.json();
}

export async function deleteDocument(documentId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/documents/${documentId}`, {
    method: "DELETE",
  });
  if (!response.ok) throw new Error(`Delete document failed: ${response.status}`);
}

export async function deleteDocumentVersion(documentId: string, versionId: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/documents/${documentId}/versions/${versionId}`, {
    method: "DELETE",
  });
  if (!response.ok) throw new Error(`Delete document version failed: ${response.status}`);
}


