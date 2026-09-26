"use client";

import { useEffect } from "react";
import { JobStatusBadge } from "@/modules/ingest/components/JobStatusBadge";
import { getIngestStatus } from "@/modules/ingest/api/ingestApi";
import type { IngestJobStatus } from "@/modules/shared/types/api";

export interface IngestJobEntry {
  jobId: string;
  filename: string;
  status: IngestJobStatus;
  documentId?: string | null;
  error?: string | null;
}

interface IngestJobListProps {
  jobs: IngestJobEntry[];
  onUpdate: (jobId: string, update: Partial<IngestJobEntry>) => void;
}

const POLL_INTERVAL_MS = 1500;
const TERMINAL_STATUSES: ReadonlySet<IngestJobStatus> = new Set(["done", "failed"]);

export function IngestJobList({ jobs, onUpdate }: IngestJobListProps) {
  const pendingIds = jobs
    .filter((job) => !TERMINAL_STATUSES.has(job.status))
    .map((job) => job.jobId)
    .join(",");

  useEffect(() => {
    if (!pendingIds) return;

    const timer = setInterval(async () => {
      for (const jobId of pendingIds.split(",")) {
        try {
          const status = await getIngestStatus(jobId);
          onUpdate(jobId, {
            status: status.status,
            documentId: status.document_id,
            error: status.error,
          });
        } catch {
          // transient poll failure; retry on next tick
        }
      }
    }, POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [pendingIds, onUpdate]);

  if (jobs.length === 0) {
    return <p className="text-sm text-gray-400 italic">Chưa có tiến trình upload nào.</p>;
  }

  return (
    <div className="space-y-2">
      {jobs.map((job) => (
        <div
          key={job.jobId}
          className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-gray-200 bg-white shadow-2xs"
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-gray-900">{job.filename}</p>
            {job.status === "failed" && job.error && (
              <p className="truncate text-xs text-red-500 mt-0.5">{job.error}</p>
            )}
            {job.status === "done" && job.documentId && (
              <p className="truncate text-xs text-gray-400 mt-0.5 font-mono">
                id: {job.documentId}
              </p>
            )}
          </div>
          <JobStatusBadge status={job.status} />
        </div>
      ))}
    </div>
  );
}
