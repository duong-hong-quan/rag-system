"use client";

import { useEffect } from "react";
import { Card } from "@/components/ui/Card";
import { JobStatusBadge } from "@/components/ingest/JobStatusBadge";
import { getIngestStatus } from "@/lib/api/ingestApi";
import type { IngestJobStatus } from "@/types/api";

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
          // transient poll failure; retry on the next tick
        }
      }
    }, POLL_INTERVAL_MS);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingIds]);

  if (jobs.length === 0) {
    return <p className="text-sm text-fg-muted">No documents uploaded yet.</p>;
  }

  return (
    <div className="space-y-2">
      {jobs.map((job) => (
        <Card key={job.jobId} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-fg-primary">{job.filename}</p>
            {job.status === "failed" && job.error && (
              <p className="truncate text-xs text-danger">{job.error}</p>
            )}
            {job.status === "done" && job.documentId && (
              <p className="truncate text-xs text-fg-muted">document_id: {job.documentId}</p>
            )}
          </div>
          <JobStatusBadge status={job.status} />
        </Card>
      ))}
    </div>
  );
}
