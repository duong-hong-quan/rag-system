"use client";

import { useCallback, useEffect, useState } from "react";
import { TopBar } from "@/modules/shared/components/TopBar";
import { ProjectModal } from "@/modules/projects/components/ProjectModal";
import { DocumentUploadForm } from "@/modules/ingest/components/DocumentUploadForm";
import { IngestJobList, type IngestJobEntry } from "@/modules/ingest/components/IngestJobList";
import { ProjectSelector } from "@/modules/projects/components/ProjectSelector";
import { DocumentHistoryList } from "@/modules/projects/components/DocumentHistoryList";
import { OpenProjectSyncCard } from "@/modules/openproject/components/OpenProjectSyncCard";
import { listProjects } from "@/modules/projects/api/projectApi";
import type { DocumentSummary, Project } from "@/modules/shared/types/api";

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
    <div className="flex h-screen flex-col bg-gray-50/50">
      <TopBar />
      <ProjectModal />

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 overflow-y-auto p-8">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Quản lý tài liệu dự án</h1>
          <p className="text-sm text-gray-500 mt-1">
            Mỗi tài liệu thuộc về một dự án cụ thể và được phân quyền truy cập nghiêm ngặt.
          </p>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-xs space-y-4">
          <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">Dự án chọn</h2>
          <ProjectSelector
            projects={projects}
            selectedProjectId={selectedProjectId}
            onSelect={handleSelectProject}
            onProjectCreated={handleProjectCreated}
          />
        </div>

        {selectedProjectId && (
          <>
            <OpenProjectSyncCard projectId={selectedProjectId} />

            <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-xs space-y-4">
              <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">Tải tài liệu mới</h2>
              <DocumentUploadForm
                projectId={selectedProjectId}
                existingDocuments={documents}
                onJobCreated={handleJobCreated}
              />
            </div>

            {jobs.length > 0 && (
              <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-xs space-y-4">
                <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">Tiến trình Upload</h2>
                <IngestJobList jobs={jobs} onUpdate={handleUpdate} />
              </div>
            )}

            <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-xs space-y-4">
              <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wider">Lịch sử tài liệu</h2>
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
