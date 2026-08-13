/**
 * Mock version-history + file-URL responses. There's no real backing file
 * in mock mode, so the "URL" wraps a placeholder note in a blob: URL —
 * clicking View/Download still does something visible rather than nothing.
 * Deliberately not a data: URL: Chrome blocks window.open() on data: URLs
 * (a longstanding anti-phishing restriction on data-URL popups) — blob:
 * URLs don't hit that restriction and behave like the real https:// S3
 * presigned URLs this stands in for.
 */

import { _mockGetVersion, mockListDocumentVersions } from "@/lib/mock/mockProjectApi";
import type { DocumentVersion, FileDisposition, FileUrl } from "@/types/api";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function mockListVersions(documentId: string): Promise<DocumentVersion[]> {
  return mockListDocumentVersions(documentId);
}

export async function mockGetVersionUrl(
  documentId: string,
  versionId: string,
  disposition: FileDisposition,
): Promise<FileUrl> {
  await delay(150);
  const version = _mockGetVersion(documentId, versionId);
  if (!version) throw new Error(`Unknown document_id/version_id`);

  const note = `Mock ${disposition} of "${version.original_filename}" (v${version.version_number}).\nNo real backend is connected — this is a placeholder file.`;
  const blob = new Blob([note], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  return { url, expires_in_seconds: 300 };
}
