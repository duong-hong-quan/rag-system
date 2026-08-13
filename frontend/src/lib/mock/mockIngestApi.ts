/**
 * Canned ingestion jobs so the upload UI can be built/tested without a live
 * backend + Postgres running — mirrors mockQueryApi's role for chat.
 */

import type {
  AccessTag,
  IngestAcceptedResponse,
  IngestJobStatus,
  IngestJobStatusResponse,
} from "@/types/api";

interface MockJob {
  status: IngestJobStatus;
  documentId: string | null;
  error: string | null;
  startedAt: number;
}

const JOBS = new Map<string, MockJob>();

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function mockUploadDocument(
  file: File,
  _accessTag: AccessTag,
): Promise<IngestAcceptedResponse> {
  await delay(300);
  const jobId = crypto.randomUUID();
  const willFail = file.name.toLowerCase().includes("fail");
  JOBS.set(jobId, {
    status: "pending",
    documentId: null,
    error: willFail ? `Unrecognized file extension for: ${file.name}` : null,
    startedAt: Date.now(),
  });
  return { job_id: jobId, status: "pending" };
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
    job.documentId = job.documentId ?? crypto.randomUUID();
  } else if (elapsed > 500) {
    job.status = "running";
  }

  return {
    job_id: jobId,
    status: job.status,
    document_id: job.documentId,
    error: job.error,
  };
}
