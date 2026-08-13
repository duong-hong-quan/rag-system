"use client";

import { useCallback, useState } from "react";
import { TopBar } from "@/components/layout/TopBar";
import { DocumentUploadForm } from "@/components/ingest/DocumentUploadForm";
import { IngestJobList, type IngestJobEntry } from "@/components/ingest/IngestJobList";

export default function IngestPage() {
  const [jobs, setJobs] = useState<IngestJobEntry[]>([]);

  const handleJobCreated = useCallback((jobId: string, filename: string) => {
    setJobs((prev) => [{ jobId, filename, status: "pending" as const }, ...prev]);
  }, []);

  const handleUpdate = useCallback((jobId: string, update: Partial<IngestJobEntry>) => {
    setJobs((prev) => prev.map((job) => (job.jobId === jobId ? { ...job, ...update } : job)));
  }, []);

  return (
    <div className="flex h-screen flex-col bg-canvas">
      <TopBar />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 overflow-y-auto p-6">
        <div>
          <h1 className="text-lg font-semibold text-fg-primary">Import document</h1>
          <p className="text-sm text-fg-muted">
            Upload a document into the corpus. Ingestion runs in the background — track progress
            below.
          </p>
        </div>

        <DocumentUploadForm onJobCreated={handleJobCreated} />

        <div>
          <h2 className="mb-2 text-sm font-medium text-fg-secondary">Uploads</h2>
          <IngestJobList jobs={jobs} onUpdate={handleUpdate} />
        </div>
      </main>
    </div>
  );
}
