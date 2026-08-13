/**
 * Canned ingestion jobs so the upload UI can be built/tested without a live
 * backend + Postgres running — mirrors mockQueryApi's role for chat. On
 * "done", registers the resulting document/version into mockProjectApi's
 * store so the document-history UI reflects mock uploads too.
 */

import {
  _mockRegisterDocument,
  _mockRegisterVersion,
  mockListProjectDocuments,
} from "@/lib/mock/mockProjectApi";
import type {
  AccessTag,
  IngestAcceptedResponse,
  IngestJobStatus,
  IngestJobStatusResponse,
} from "@/types/api";

interface MockJob {
  status: IngestJobStatus;
  projectId: string;
  filename: string;
  accessTag: AccessTag;
  targetDocumentId: string | null;
  documentId: string | null;
  versionId: string | null;
  error: string | null;
  startedAt: number;
  registered: boolean;
}

const JOBS = new Map<string, MockJob>();

const EXTENSION_TO_FORMAT: Record<string, string> = {
  ".pdf": "pdf",
  ".docx": "docx",
  ".md": "markdown",
  ".markdown": "markdown",
  ".txt": "text",
};

function guessSourceFormat(filename: string): string {
  const lower = filename.toLowerCase();
  const match = Object.entries(EXTENSION_TO_FORMAT).find(([ext]) => lower.endsWith(ext));
  return match ? match[1] : "text";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function mockUploadDocument(
  file: File,
  projectId: string,
  accessTag: AccessTag,
  documentId: string | null,
): Promise<IngestAcceptedResponse> {
  await delay(300);
  const jobId = crypto.randomUUID();
  const willFail = file.name.toLowerCase().includes("fail");
  JOBS.set(jobId, {
    status: "pending",
    projectId,
    filename: file.name,
    accessTag,
    targetDocumentId: documentId,
    documentId: null,
    versionId: null,
    error: willFail ? `Unrecognized file extension for: ${file.name}` : null,
    startedAt: Date.now(),
    registered: false,
  });
  return { job_id: jobId, status: "pending" };
}

async function registerCompletedJob(job: MockJob): Promise<void> {
  if (job.registered) return;
  job.registered = true;

  const existingDocs = await mockListProjectDocuments(job.projectId);
  const existing = job.targetDocumentId
    ? existingDocs.find((d) => d.id === job.targetDocumentId)
    : null;

  const documentId = job.targetDocumentId ?? crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const versionNumber = (existing?.version_count ?? 0) + 1;
  const now = new Date().toISOString();

  job.documentId = documentId;
  job.versionId = versionId;

  _mockRegisterVersion(documentId, {
    id: versionId,
    version_number: versionNumber,
    access_tag: job.accessTag,
    original_filename: job.filename,
    source_format: guessSourceFormat(job.filename),
    size_bytes: 0,
    created_at: now,
  });
  _mockRegisterDocument(job.projectId, {
    id: documentId,
    title: existing?.title ?? job.filename,
    version_count: versionNumber,
    latest_version_number: versionNumber,
    latest_access_tag: job.accessTag,
    latest_uploaded_at: now,
  });
}

export async function mockGetIngestStatus(jobId: string): Promise<IngestJobStatusResponse> {
  await delay(150);
  const job = JOBS.get(jobId);
  if (!job) throw new Error(`Unknown job_id: ${jobId}`);

  const elapsed = Date.now() - job.startedAt;
  if (job.error) {
    job.status = elapsed > 1200 ? "failed" : elapsed > 400 ? "running" : "pending";
  } else if (elapsed > 2200) {
    job.status = "done";
    await registerCompletedJob(job);
  } else if (elapsed > 500) {
    job.status = "running";
  }

  return {
    job_id: jobId,
    status: job.status,
    document_id: job.documentId,
    version_id: job.versionId,
    error: job.error,
  };
}
