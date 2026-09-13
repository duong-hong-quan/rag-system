import type { DocumentVersion, FileDisposition, FileUrl } from "@/modules/shared/types/api";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL !== undefined && process.env.NEXT_PUBLIC_API_BASE_URL !== ""
    ? process.env.NEXT_PUBLIC_API_BASE_URL
    : typeof window !== "undefined" && window.location.port === "3000" && !window.location.hostname.includes("backend")
    ? ""
    : "http://localhost:8000";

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

