"use client";

import { useCallback, useEffect, useState } from "react";
import { TopBar } from "@/components/layout/TopBar";
import { DocumentUploadForm } from "@/components/ingest/DocumentUploadForm";
import { IngestJobList, type IngestJobEntry } from "@/components/ingest/IngestJobList";
import { ProjectSelector } from "@/components/projects/ProjectSelector";
import { DocumentHistoryList } from "@/components/projects/DocumentHistoryList";
import { listProjects } from "@/lib/api/projectApi";
import type { DocumentSummary, Project } from "@/types/api";

export default function IngestPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [refreshToken, setRefreshToken] = useState(0);
  const [jobs, setJobs] = useState<IngestJobEntry[]>([]);

  useEffect(() => {
    listProjects().then((loaded) => {
      setProjects(loaded);
      const first = loaded[0];
      if (first) setSelectedProjectId((prev) => prev ?? first.id);
    });
  }, []);

  const handleProjectCreated = useCallback((project: Project) => {
    setProjects((prev) => [project, ...prev]);
    setSelectedProjectId(project.id);
    setJobs([]);
  }, []);

  const handleSelectProject = useCallback((projectId: string) => {
    setSelectedProjectId(projectId);
    setJobs([]);
  }, []);

  const handleJobCreated = useCallback((jobId: string, filename: string) => {
    setJobs((prev) => [{ jobId, filename, status: "pending" as const }, ...prev]);
  }, []);

  const handleUpdate = useCallback((jobId: string, update: Partial<IngestJobEntry>) => {
    setJobs((prev) =>
      prev.map((job) => {
        if (job.jobId !== jobId) return job;
        if (update.status === "done" && job.status !== "done") {
          setRefreshToken((token) => token + 1);
        }
        return { ...job, ...update };
      }),
    );
  }, []);

  return (
    <div className="flex h-screen flex-col bg-canvas">
      <TopBar />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 overflow-y-auto p-6">
        <div>
          <h1 className="text-lg font-semibold text-fg-primary">Import document</h1>
          <p className="text-sm text-fg-muted">
            Documents belong to a project. Pick or create one, then upload a new document or a new
            version of an existing one.
          </p>
        </div>

        <div>
          <h2 className="mb-2 text-sm font-medium text-fg-secondary">Project</h2>
          <ProjectSelector
            projects={projects}
            selectedProjectId={selectedProjectId}
            onSelect={handleSelectProject}
            onProjectCreated={handleProjectCreated}
          />
        </div>

        {selectedProjectId && (
          <>
            <DocumentUploadForm
              projectId={selectedProjectId}
              existingDocuments={documents}
              onJobCreated={handleJobCreated}
            />

            <div>
              <h2 className="mb-2 text-sm font-medium text-fg-secondary">Uploads</h2>
              <IngestJobList jobs={jobs} onUpdate={handleUpdate} />
            </div>

            <div>
              <h2 className="mb-2 text-sm font-medium text-fg-secondary">Document history</h2>
              <DocumentHistoryList
                projectId={selectedProjectId}
                refreshToken={refreshToken}
                onLoaded={setDocuments}
              />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
