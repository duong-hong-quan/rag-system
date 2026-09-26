"use client";

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { Modal, message, Tooltip, Progress } from "antd";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { listProjectDocuments, getProjectStats } from "@/modules/projects/api/projectApi";
import {
  uploadDocument,
  getIngestStatus,
  listProjectIngestJobs,
  cancelIngestJob,
} from "@/modules/ingest/api/ingestApi";
import {
  listVersions,
  getVersionUrl,
  deleteDocument,
  deleteDocumentVersion,
} from "@/modules/projects/api/documentApi";
import { useOpenProjectSync } from "@/modules/openproject/hooks/useOpenProjectSync";
import { OpenProjectSyncCard } from "@/modules/openproject/components/OpenProjectSyncCard";
import { JobStatusBadge } from "@/modules/ingest/components/JobStatusBadge";
import type {
  DocumentSummary,
  DocumentVersion,
  AccessTag,
  IngestJobStatus,
  IngestJobStage,
} from "@/modules/shared/types/api";

interface DocItem {
  id: string;
  name: string;
  category: string;
  tag: string;
  tagType: AccessTag;
  size: string;
  author: string;
  date: string;
  rawDate?: string | null;
  status: "ready" | "indexing" | "error";
  format: "pdf" | "docx" | "md" | "json" | "xlsx" | "txt";
  summary: string;
  versionCount: number;
  latestVersionNumber: number;
}

export interface IngestJobEntry {
  jobId: string;
  filename: string;
  status: IngestJobStatus;
  stage?: IngestJobStage;
  progress?: number;
  message?: string;
  totalChunks?: number;
  chunksProcessed?: number;
  documentId?: string | null;
  error?: string | null;
  startedAt: string;
}

interface DocumentsPageProps {
  defaultTab?: "repository" | "upload" | "openproject";
}

export default function DocumentsPage({ defaultTab = "repository" }: DocumentsPageProps) {
  const { t, i18n } = useTranslation();
  const { activeProjectId, activeProject } = useProjects();
  const currentLocale = i18n.language === "vi" ? "vi-VN" : "en-US";

  // Active view tab: "repository" (Kho tài liệu), "upload" (Nạp & Pipeline), "openproject" (Đồng bộ)
  const [activeTab, setActiveTab] = useState<"repository" | "upload" | "openproject">(defaultTab);

  // Documents & Stats
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<DocItem | null>(null);
  const [docVersions, setDocVersions] = useState<DocumentVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalChunks, setTotalChunks] = useState<number | null>(null);

  // View modes & filters
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTag, setFilterTag] = useState<string>("all");
  const [filterFormat, setFilterFormat] = useState<string>("all");

  // Multi-file Staging for Ingest Studio
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [uploadTag, setUploadTag] = useState<AccessTag>("internal");
  const [targetDocId, setTargetDocId] = useState<string>("__new__");
  const [isUploadingBatch, setIsUploadingBatch] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Live Ingest Jobs Queue
  const [jobs, setJobs] = useState<IngestJobEntry[]>([]);

  // Quick Modal Upload (from header button)
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [modalFile, setModalFile] = useState<File | null>(null);
  const [modalTag, setModalTag] = useState<AccessTag>("internal");
  const [modalTargetDoc, setModalTargetDoc] = useState<DocItem | null>(null);
  const [modalUploading, setModalUploading] = useState(false);

  // OpenProject Sync integration hook
  const { config: opConfig } = useOpenProjectSync(activeProjectId);

  // Helper to format file sizes
  const formatBytes = (bytes?: number) => {
    if (!bytes || bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  // Sync real documents & stats from backend
  const loadRealDocuments = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    try {
      const [realDocs, stats]: [DocumentSummary[], any] = await Promise.all([
        listProjectDocuments(activeProjectId).catch(() => []),
        getProjectStats(activeProjectId).catch(() => null),
      ]);

      if (stats?.total_chunks !== undefined) {
        setTotalChunks(stats.total_chunks);
      }

      if (realDocs && realDocs.length > 0) {
        const mapped: DocItem[] = realDocs.map((d) => {
          const ext = d.title.split(".").pop()?.toLowerCase();
          const format: DocItem["format"] =
            ext === "pdf"
              ? "pdf"
              : ext === "md"
              ? "md"
              : ext === "json"
              ? "json"
              : ext === "xlsx" || ext === "xls"
              ? "xlsx"
              : ext === "txt"
              ? "txt"
              : "docx";

          const tagType: AccessTag =
            d.latest_access_tag === "confidential"
              ? "confidential"
              : d.latest_access_tag === "public"
              ? "public"
              : "internal";

          return {
            id: d.id,
            name: d.title,
            category: `v${d.latest_version_number || 1}`,
            tag:
              tagType === "confidential"
                ? t("documents.access_confidential")
                : tagType === "internal"
                ? t("documents.access_internal")
                : t("documents.access_public"),
            tagType,
            size: t("documents.status_indexed"),
            author: "RAG System",
            date: d.latest_uploaded_at
              ? new Date(d.latest_uploaded_at).toLocaleDateString(currentLocale)
              : t("documents.status_ready"),
            rawDate: d.latest_uploaded_at,
            status: "ready",
            format,
            summary: `Project document with ${d.version_count} versions under RBAC policy.`,
            versionCount: d.version_count,
            latestVersionNumber: d.latest_version_number || 1,
          };
        });

        setDocs(mapped);
        setSelectedDoc((prev) => {
          if (prev && mapped.find((m) => m.id === prev.id)) {
            return mapped.find((m) => m.id === prev.id)!;
          }
          return mapped[0] || null;
        });
      } else {
        setDocs([]);
        setSelectedDoc(null);
      }
    } catch (err) {
      console.error("Failed to load real documents:", err);
      setDocs([]);
      setSelectedDoc(null);
    } finally {
      setLoading(false);
    }
  }, [activeProjectId, t, currentLocale]);

  // Load active & recent project jobs from persistent backend
  const loadProjectJobs = useCallback(async () => {
    if (!activeProjectId) return;
    try {
      const res = await listProjectIngestJobs(activeProjectId);
      if (res && res.jobs) {
        setJobs(
          res.jobs.map((j) => ({
            jobId: j.job_id,
            filename: j.filename || "Document",
            status: j.status,
            stage: j.stage,
            progress: j.progress ?? (j.status === "done" ? 100 : 0),
            message: j.message,
            totalChunks: j.total_chunks,
            chunksProcessed: j.chunks_processed,
            documentId: j.document_id,
            error: j.error,
            startedAt: j.created_at
              ? new Date(j.created_at).toLocaleTimeString(currentLocale)
              : new Date().toLocaleTimeString(currentLocale),
          }))
        );
      }
    } catch (err) {
      console.warn("Failed to load project jobs:", err);
    }
  }, [activeProjectId, currentLocale]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadRealDocuments();
      loadProjectJobs();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadRealDocuments, loadProjectJobs]);

  // Load versions when selected doc changes
  useEffect(() => {
    if (!selectedDoc) {
      const timer = setTimeout(() => {
        setDocVersions([]);
      }, 0);
      return () => clearTimeout(timer);
    }
    let cancelled = false;
    listVersions(selectedDoc.id)
      .then((versions) => {
        if (!cancelled) setDocVersions(versions);
      })
      .catch((err) => {
        console.warn("Failed to load document versions:", err);
        if (!cancelled) setDocVersions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDoc]);

  // Polling Ingest Jobs Queue every 1.5s
  useEffect(() => {
    const activeJobs = jobs.filter((j) => j.status === "pending" || j.status === "running");
    if (activeJobs.length === 0) return;

    const interval = setInterval(async () => {
      let hasCompleted = false;
      const updated = await Promise.all(
        jobs.map(async (job) => {
          if (job.status === "done" || job.status === "failed" || job.status === "cancelled") return job;
          try {
            const statusRes = await getIngestStatus(job.jobId);
            if (statusRes.status === "done") {
              hasCompleted = true;
              message.success(t("documents.toast_job_completed", { name: job.filename }));
            } else if (statusRes.status === "failed") {
              message.error(
                t("documents.toast_job_failed", {
                  name: job.filename,
                  error: statusRes.error || "Unknown error",
                })
              );
            }
            return {
              ...job,
              status: statusRes.status,
              stage: statusRes.stage ?? job.stage,
              progress: statusRes.progress ?? job.progress,
              message: statusRes.message ?? job.message,
              totalChunks: statusRes.total_chunks ?? job.totalChunks,
              chunksProcessed: statusRes.chunks_processed ?? job.chunksProcessed,
              documentId: statusRes.document_id ?? job.documentId,
              error: statusRes.error ?? job.error,
            };
          } catch {
            return job;
          }
        })
      );

      setJobs(updated);
      if (hasCompleted) {
        loadRealDocuments();
      }
    }, 1500);

    return () => clearInterval(interval);
  }, [jobs, loadRealDocuments, t]);

  const handleCancelJob = async (jobId: string, filename: string) => {
    try {
      await cancelIngestJob(jobId);
      message.info(t("documents.toast_job_cancelled", { name: filename }));
      setJobs((prev) =>
        prev.map((j) =>
          j.jobId === jobId
            ? { ...j, status: "cancelled", stage: "cancelled", message: t("documents.job_cancelled_by_user", "Đã hủy bỏ bởi người dùng") }
            : j
        )
      );
    } catch (err: any) {
      message.error(err.message || t("documents.toast_job_cancel_failed", "Không thể hủy tiến trình"));
    }
  };

  // Open file in browser or download
  const handleOpenFile = async (disposition: "inline" | "attachment") => {
    if (!selectedDoc) return;
    try {
      const latestVersion = docVersions[0];
      if (!latestVersion) {
        message.warning(t("documents.toast_no_version"));
        return;
      }
      const urlInfo = await getVersionUrl(selectedDoc.id, latestVersion.id, disposition);
      if (urlInfo?.url) {
        window.open(urlInfo.url, "_blank");
      }
    } catch (err: any) {
      message.error(`${err.message}`);
    }
  };

  // Open specific version file
  const handleOpenVersionFile = async (versionId: string, disposition: "inline" | "attachment") => {
    if (!selectedDoc) return;
    try {
      const urlInfo = await getVersionUrl(selectedDoc.id, versionId, disposition);
      if (urlInfo?.url) {
        window.open(urlInfo.url, "_blank");
      }
    } catch (err: any) {
      message.error(`${err.message}`);
    }
  };

  // Delete entire document
  const handleDeleteDocument = (docId: string, docName: string) => {
    Modal.confirm({
      title: t("documents.confirm_delete_doc_title"),
      content: t("documents.confirm_delete_doc_content", { name: docName }),
      okText: t("documents.confirm_delete_doc_ok"),
      okType: "danger",
      cancelText: t("documents.modal_btn_cancel"),
      async onOk() {
        try {
          await deleteDocument(docId);
          message.success(t("documents.toast_delete_doc_success", { name: docName }));
          await loadRealDocuments();
        } catch (err: any) {
          message.error(`${err.message}`);
        }
      },
    });
  };

  // Delete specific version
  const handleDeleteVersion = (docId: string, versionId: string, verNum: number) => {
    Modal.confirm({
      title: t("documents.confirm_delete_ver_title"),
      content: t("documents.confirm_delete_ver_content", { version: verNum }),
      okText: t("documents.confirm_delete_ver_ok"),
      okType: "danger",
      cancelText: t("documents.modal_btn_cancel"),
      async onOk() {
        try {
          await deleteDocumentVersion(docId, versionId);
          message.success(t("documents.toast_delete_ver_success", { version: verNum }));
          await loadRealDocuments();
          if (selectedDoc) {
            const updated = await listVersions(docId);
            setDocVersions(updated);
          }
        } catch (err: any) {
          message.error(`${err.message}`);
        }
      },
    });
  };

  // Drag and Drop Handlers for Ingest Studio
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const newFiles = Array.from(e.dataTransfer.files);
      setStagedFiles((prev) => [...prev, ...newFiles]);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const newFiles = Array.from(e.target.files);
      setStagedFiles((prev) => [...prev, ...newFiles]);
    }
  };

  const removeStagedFile = (index: number) => {
    setStagedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // Batch upload execution in Ingest Studio
  const handleStartBatchUpload = async () => {
    if (!activeProjectId) {
      message.warning(t("documents.toast_no_project"));
      return;
    }
    if (stagedFiles.length === 0) {
      message.warning(t("documents.toast_no_file"));
      return;
    }

    setIsUploadingBatch(true);
    const parentDocId = targetDocId === "__new__" ? null : targetDocId;

    try {
      for (const file of stagedFiles) {
        try {
          const res = await uploadDocument(file, activeProjectId, uploadTag, parentDocId);
          setJobs((prev) => [
            {
              jobId: res.job_id,
              filename: file.name,
              status: res.status || "pending",
              stage: res.stage || "queued",
              progress: res.progress ?? 0,
              message: res.message || "Đang chờ trong hàng đợi...",
              startedAt: new Date().toLocaleTimeString(currentLocale),
            },
            ...prev,
          ]);
        } catch (err: any) {
          message.error(`"${file.name}": ${err.message}`);
        }
      }
      message.success(t("documents.toast_batch_queued", { count: stagedFiles.length }));
      setStagedFiles([]);
    } finally {
      setIsUploadingBatch(false);
    }
  };

  // Quick Modal Upload submission
  const handleModalUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalFile || !activeProjectId) return;

    setModalUploading(true);
    const fileName = modalFile.name;
    const parentDocId = modalTargetDoc ? modalTargetDoc.id : null;

    try {
      const res = await uploadDocument(modalFile, activeProjectId, modalTag, parentDocId);
      setIsUploadModalOpen(false);
      setModalFile(null);
      setModalTargetDoc(null);

      setJobs((prev) => [
        {
          jobId: res.job_id,
          filename: fileName,
          status: res.status || "pending",
          stage: res.stage || "queued",
          progress: res.progress ?? 0,
          message: res.message || "Đang chờ trong hàng đợi...",
          startedAt: new Date().toLocaleTimeString(currentLocale),
        },
        ...prev,
      ]);

      message.success(t("documents.toast_modal_queued", { name: fileName }));
      setActiveTab("upload");
    } catch (err: any) {
      message.error(`${err.message}`);
    } finally {
      setModalUploading(false);
    }
  };

  // Filtered documents list
  const filteredDocs = useMemo(() => {
    return docs.filter((item) => {
      const matchSearch =
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.category.toLowerCase().includes(searchQuery.toLowerCase());

      const matchTag =
        filterTag === "all" ||
        (filterTag === "confidential" && item.tagType === "confidential") ||
        (filterTag === "internal" && item.tagType === "internal") ||
        (filterTag === "public" && item.tagType === "public");

      const matchFormat = filterFormat === "all" || item.format === filterFormat;

      return matchSearch && matchTag && matchFormat;
    });
  }, [docs, searchQuery, filterTag, filterFormat]);

  const uniqueAccessTags = new Set(docs.map((d) => d.tagType)).size;

  // File icon selector helper
  const getFileBadgeIcon = (format: DocItem["format"]) => {
    switch (format) {
      case "pdf":
        return {
          icon: "picture_as_pdf",
          bg: "bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200/80 dark:border-rose-900/60",
        };
      case "docx":
        return {
          icon: "article",
          bg: "bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border-blue-200/80 dark:border-blue-900/60",
        };
      case "xlsx":
        return {
          icon: "table_chart",
          bg: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-900/60",
        };
      case "md":
        return {
          icon: "description",
          bg: "bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border-purple-200/80 dark:border-purple-900/60",
        };
      case "txt":
        return {
          icon: "text_snippet",
          bg: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700",
        };
      default:
        return {
          icon: "draft",
          bg: "bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border-amber-200/80 dark:border-amber-900/60",
        };
    }
  };

  return (
    <AppShell>
      <div className="w-full p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
        {/* Top Header & Dynamic Breadcrumb */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-slate-800">
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-medium">
              <span className="hover:text-primary transition-colors cursor-pointer">
                {t("documents.breadcrumb_home")}
              </span>
              <span>/</span>
              <span className="hover:text-primary transition-colors cursor-pointer">
                {activeProject?.name || activeProjectId || t("documents.breadcrumb_project")}
              </span>
              <span>/</span>
              <span className="text-primary font-semibold">
                {t("documents.breadcrumb_ingest")}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
              <span>{t("documents.page_title")}</span>
              {activeProject && (
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-semibold">
                  {activeProject.name}
                </span>
              )}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {t("documents.page_subtitle")}
            </p>
          </div>

          {/* Header Action Buttons */}
          <div className="flex items-center flex-wrap gap-2.5">
            <button
              onClick={() => loadRealDocuments()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/80 text-xs sm:text-sm font-semibold shadow-xs transition-all"
              title={t("documents.btn_refresh_tooltip")}
            >
              <span className={`material-symbols-outlined text-[18px] ${loading ? "animate-spin text-primary" : "text-slate-500 dark:text-slate-400"}`}>
                sync
              </span>
              <span className="hidden sm:inline">{t("documents.btn_refresh")}</span>
            </button>

            <button
              onClick={() => {
                setModalTargetDoc(null);
                setModalFile(null);
                setIsUploadModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs sm:text-sm font-semibold shadow-sm transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
              <span>{t("documents.btn_quick_upload")}</span>
            </button>
          </div>
        </div>

        {/* Dynamic Metrics Cards Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Total Documents */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between transition-all hover:border-primary/40">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-semibold">
              <span>{t("documents.stat_total_docs")}</span>
              <span className="material-symbols-outlined text-primary text-[20px]">folder_open</span>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-slate-900 dark:text-slate-100">{docs.length}</span>
              <span className="text-emerald-700 dark:text-emerald-400 font-mono text-[11px] font-semibold flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200/80 dark:border-emerald-800">
                <span className="material-symbols-outlined text-[13px]">verified</span>
                {t("documents.stat_synced")}
              </span>
            </div>
          </div>

          {/* Card 2: Vector Chunks (HNSW) */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between transition-all hover:border-primary/40">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-semibold">
              <span>{t("documents.stat_vector_chunks")}</span>
              <span className="material-symbols-outlined text-blue-600 dark:text-blue-400 text-[20px]">hub</span>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                {totalChunks !== null ? totalChunks.toLocaleString(currentLocale) : "0"}
              </span>
              <span className="text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-blue-200/80 dark:border-blue-800">
                {t("documents.stat_dim_sbert")}
              </span>
            </div>
          </div>

          {/* Card 3: RBAC Security Permissions */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between transition-all hover:border-primary/40">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-semibold">
              <span>{t("documents.stat_permission_groups")}</span>
              <span className="material-symbols-outlined text-amber-600 dark:text-amber-400 text-[20px]">lock</span>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                {uniqueAccessTags} {t("documents.stat_groups_unit")}
              </span>
              <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200/80 dark:border-amber-800 rounded-full font-mono text-[11px] font-semibold">
                {t("documents.stat_rbac_active")}
              </span>
            </div>
          </div>

          {/* Card 4: Storage & Pipeline */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between transition-all hover:border-primary/40">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-semibold">
              <span>{t("documents.stat_storage_pipeline")}</span>
              <span className="material-symbols-outlined text-purple-600 dark:text-purple-400 text-[20px]">cloud_done</span>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-purple-600 dark:text-purple-400">MinIO S3</span>
              <span className="text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/40 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-purple-200/80 dark:border-purple-800">
                {t("documents.stat_auto_chunking")}
              </span>
            </div>
          </div>
        </div>

        {/* 3 Main Segmented Enterprise Tabs */}
        <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 gap-1 w-full max-w-xl">
          <button
            onClick={() => setActiveTab("repository")}
            className={`flex-1 py-2 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              activeTab === "repository"
                ? "bg-white dark:bg-slate-900 text-primary shadow-xs border border-slate-200/80 dark:border-slate-700"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">folder_data</span>
            <span>{t("documents.tab_repository")}</span>
            <span className="px-1.5 py-0.2 rounded-full text-[11px] font-bold bg-primary/10 text-primary">
              {docs.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab("upload")}
            className={`flex-1 py-2 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              activeTab === "upload"
                ? "bg-white dark:bg-slate-900 text-primary shadow-xs border border-slate-200/80 dark:border-slate-700"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">rocket_launch</span>
            <span>{t("documents.tab_upload_pipeline")}</span>
            {jobs.some((j) => j.status === "pending" || j.status === "running") && (
              <span className="w-2 h-2 rounded-full bg-blue-500 animate-ping"></span>
            )}
          </button>

          <button
            onClick={() => setActiveTab("openproject")}
            className={`flex-1 py-2 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              activeTab === "openproject"
                ? "bg-white dark:bg-slate-900 text-primary shadow-xs border border-slate-200/80 dark:border-slate-700"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">sync_alt</span>
            <span>{t("documents.tab_openproject")}</span>
            {opConfig?.is_active && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            )}
          </button>
        </div>

        {/* TAB 1: KHO TÀI LIỆU & CHỈ MỤC */}
        {activeTab === "repository" && (
          <div className="space-y-4">
            {/* Filter & Search Bar */}
            <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 flex-1">
                  {/* Search box */}
                  <div className="relative min-w-[240px] flex-1">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                      search
                    </span>
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-1 focus:ring-primary border border-slate-200/80 dark:border-slate-700 transition-colors"
                      placeholder={t("documents.search_placeholder")}
                      type="text"
                    />
                    {searchQuery && (
                      <button
                        onClick={() => setSearchQuery("")}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        <span className="material-symbols-outlined text-[16px]">close</span>
                      </button>
                    )}
                  </div>

                  {/* Filter Access Tag */}
                  <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700 text-xs">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                      {t("documents.filter_access")}
                    </span>
                    <select
                      value={filterTag}
                      onChange={(e) => setFilterTag(e.target.value)}
                      className="bg-transparent text-slate-900 dark:text-slate-100 font-semibold focus:outline-none cursor-pointer"
                    >
                      <option value="all">{t("documents.all_access")}</option>
                      <option value="internal">{t("documents.access_internal")}</option>
                      <option value="confidential">{t("documents.access_confidential")}</option>
                      <option value="public">{t("documents.access_public")}</option>
                    </select>
                  </div>

                  {/* Filter Format */}
                  <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700 text-xs">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                      {t("documents.filter_format")}
                    </span>
                    <select
                      value={filterFormat}
                      onChange={(e) => setFilterFormat(e.target.value)}
                      className="bg-transparent text-slate-900 dark:text-slate-100 font-semibold focus:outline-none cursor-pointer"
                    >
                      <option value="all">{t("documents.all_formats")}</option>
                      <option value="pdf">{t("documents.format_pdf")}</option>
                      <option value="docx">{t("documents.format_docx")}</option>
                      <option value="xlsx">{t("documents.format_xlsx")}</option>
                      <option value="md">{t("documents.format_md")}</option>
                      <option value="txt">{t("documents.format_txt")}</option>
                      <option value="json">{t("documents.format_json")}</option>
                    </select>
                  </div>
                </div>

                {/* View Mode Toggle & Count */}
                <div className="flex items-center justify-between lg:justify-end gap-3 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-200/80 dark:border-slate-800">
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                    {t("documents.docs_count_ratio", { shown: filteredDocs.length, total: docs.length })}
                  </span>

                  <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-700">
                    <button
                      onClick={() => setViewMode("table")}
                      className={`p-1.5 rounded-md transition-colors ${
                        viewMode === "table"
                          ? "bg-white dark:bg-slate-900 text-primary shadow-xs"
                          : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                      }`}
                      title={t("documents.view_table_title")}
                    >
                      <span className="material-symbols-outlined text-[18px]">table_rows</span>
                    </button>
                    <button
                      onClick={() => setViewMode("grid")}
                      className={`p-1.5 rounded-md transition-colors ${
                        viewMode === "grid"
                          ? "bg-white dark:bg-slate-900 text-primary shadow-xs"
                          : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                      }`}
                      title={t("documents.view_grid_title")}
                    >
                      <span className="material-symbols-outlined text-[18px]">grid_view</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Empty State */}
            {docs.length === 0 && !loading ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-12 text-center border border-slate-200/80 dark:border-slate-800 flex flex-col items-center justify-center gap-4">
                <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-3xl">upload_file</span>
                </div>
                <div className="max-w-md">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t("documents.empty_repo_title")}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                    {t("documents.empty_repo_desc")}
                  </p>
                </div>
                <button
                  onClick={() => setActiveTab("upload")}
                  className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white font-semibold text-xs flex items-center gap-2 shadow-xs transition-all"
                >
                  <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                  <span>{t("documents.empty_repo_cta")}</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Main Documents Content (Col 8) */}
                <div className="lg:col-span-8 flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800 overflow-hidden">
                  {/* Table View */}
                  {viewMode === "table" ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-700 dark:text-slate-300 border-b border-slate-200/80 dark:border-slate-800">
                            <th className="py-3 px-3.5 font-semibold">{t("documents.col_name")}</th>
                            <th className="py-3 px-3 font-semibold">{t("documents.col_access")}</th>
                            <th className="py-3 px-3 font-semibold">{t("documents.col_version")}</th>
                            <th className="py-3 px-3 font-semibold">{t("documents.col_date")}</th>
                            <th className="py-3 px-3 font-semibold">{t("documents.col_ai_status")}</th>
                            <th className="py-3 px-3.5 text-right font-semibold">{t("documents.col_actions")}</th>
                          </tr>
                        </thead>
                        <tbody className="text-xs divide-y divide-slate-100 dark:divide-slate-800 text-slate-900 dark:text-slate-100">
                          {filteredDocs.map((item) => {
                            const isSelected = selectedDoc?.id === item.id;
                            const badge = getFileBadgeIcon(item.format);
                            return (
                              <tr
                                key={item.id}
                                onClick={() => setSelectedDoc(item)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected
                                    ? "bg-primary/5 dark:bg-primary/10 border-l-2 border-primary"
                                    : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                }`}
                              >
                                <td className="py-3.5 px-3.5">
                                  <div className="flex items-center gap-2.5">
                                    <div
                                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${badge.bg}`}
                                    >
                                      <span className="material-symbols-outlined text-[20px]">
                                        {badge.icon}
                                      </span>
                                    </div>
                                    <div className="flex flex-col min-w-0 max-w-[220px]">
                                      <span
                                        className={`font-semibold truncate text-xs ${
                                          isSelected ? "text-primary" : "text-slate-900 dark:text-slate-100"
                                        }`}
                                      >
                                        {item.name}
                                      </span>
                                      <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                                        v{item.latestVersionNumber} · {item.size}
                                      </span>
                                    </div>
                                  </div>
                                </td>

                                <td className="py-3.5 px-3">
                                  <span
                                    className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                                      item.tagType === "confidential"
                                        ? "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200/80 dark:border-rose-900/60"
                                        : item.tagType === "public"
                                        ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-900/60"
                                        : "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border border-blue-200/80 dark:border-blue-900/60"
                                    }`}
                                  >
                                    {item.tagType === "confidential" && (
                                      <span className="material-symbols-outlined text-[13px]">lock</span>
                                    )}
                                    {item.tag}
                                  </span>
                                </td>

                                <td className="py-3.5 px-3 font-mono font-semibold">
                                  v{item.latestVersionNumber}{" "}
                                  <span className="text-slate-500 dark:text-slate-400 font-normal font-sans">
                                    ({t("documents.version_count_suffix", { count: item.versionCount })})
                                  </span>
                                </td>

                                <td className="py-3.5 px-3 text-slate-500 dark:text-slate-400 font-medium">
                                  {item.date}
                                </td>

                                <td className="py-3.5 px-3">
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800 text-[11px] font-semibold">
                                    <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                    {t("documents.status_indexed")}
                                  </span>
                                </td>

                                <td className="py-3.5 px-3.5 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    <Tooltip title={t("documents.tooltip_view_original")}>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedDoc(item);
                                          handleOpenFile("inline");
                                        }}
                                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-primary transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[18px]">visibility</span>
                                      </button>
                                    </Tooltip>

                                    <Tooltip title={t("documents.tooltip_upload_version")}>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedDoc(item);
                                          setTargetDocId(item.id);
                                          setActiveTab("upload");
                                        }}
                                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-blue-600 dark:text-blue-400 transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[18px]">upgrade</span>
                                      </button>
                                    </Tooltip>

                                    <Tooltip title={t("documents.tooltip_delete_doc")}>
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteDocument(item.id, item.name);
                                        }}
                                        className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[18px]">delete</span>
                                      </button>
                                    </Tooltip>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    /* Grid Cards View */
                    <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {filteredDocs.map((item) => {
                        const isSelected = selectedDoc?.id === item.id;
                        const badge = getFileBadgeIcon(item.format);
                        return (
                          <div
                            key={item.id}
                            onClick={() => setSelectedDoc(item)}
                            className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                              isSelected
                                ? "bg-primary/5 dark:bg-primary/10 border-primary/40 shadow-xs"
                                : "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-primary/40 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${badge.bg}`}
                                >
                                  <span className="material-symbols-outlined text-[22px]">
                                    {badge.icon}
                                  </span>
                                </div>
                                <div className="min-w-0">
                                  <h4 className="font-semibold text-xs text-slate-900 dark:text-slate-100 truncate">
                                    {item.name}
                                  </h4>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    v{item.latestVersionNumber} ({t("documents.version_count_suffix", { count: item.versionCount })}) · {item.date}
                                  </p>
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold shrink-0 ${
                                  item.tagType === "confidential"
                                    ? "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200/80 dark:border-rose-900/60"
                                    : item.tagType === "public"
                                    ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-900/60"
                                    : "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border border-blue-200/80 dark:border-blue-900/60"
                                }`}
                              >
                                {item.tag}
                              </span>
                            </div>

                            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold text-[11px]">
                                <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                {t("documents.status_ready")}
                              </span>

                              <div className="flex items-center gap-1">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedDoc(item);
                                    handleOpenFile("inline");
                                  }}
                                  className="p-1 text-slate-400 hover:text-primary"
                                  title={t("documents.tooltip_view_original")}
                                >
                                  <span className="material-symbols-outlined text-[18px]">visibility</span>
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedDoc(item);
                                    setTargetDocId(item.id);
                                    setActiveTab("upload");
                                  }}
                                  className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
                                  title={t("documents.tooltip_upload_version")}
                                >
                                  <span className="material-symbols-outlined text-[18px]">upgrade</span>
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteDocument(item.id, item.name);
                                  }}
                                  className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                                  title={t("documents.tooltip_delete_doc")}
                                >
                                  <span className="material-symbols-outlined text-[18px]">delete</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Table Footer */}
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between border-t border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {t("documents.table_footer_showing", { shown: filteredDocs.length, total: docs.length })}
                    </span>
                    <span className="font-semibold text-primary">{t("documents.table_footer_status")}</span>
                  </div>
                </div>

                {/* Document Details & Version History Inspector (Col 4) */}
                <div className="lg:col-span-4 flex flex-col gap-4">
                  {selectedDoc ? (
                    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 flex flex-col gap-4">
                      {/* Title & Badge */}
                      <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-primary text-[20px]">
                            description
                          </span>
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {t("documents.inspector_title")}
                          </span>
                        </div>
                        <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-semibold border border-emerald-200/80 dark:border-emerald-800">
                          {t("documents.inspector_hnsw")}
                        </span>
                      </div>

                      {/* Header file info */}
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center gap-3">
                        <div
                          className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border ${
                            getFileBadgeIcon(selectedDoc.format).bg
                          }`}
                        >
                          <span className="material-symbols-outlined text-[24px]">
                            {getFileBadgeIcon(selectedDoc.format).icon}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">
                            {selectedDoc.name}
                          </h4>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {t("documents.inspector_latest_ver", { version: selectedDoc.latestVersionNumber, date: selectedDoc.date })}
                          </p>
                        </div>
                      </div>

                      {/* Metadata Grid */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex flex-col gap-0.5">
                          <span className="text-[10px] uppercase font-semibold text-slate-400 dark:text-slate-500">
                            {t("documents.inspector_label_access")}
                          </span>
                          <span className="font-semibold text-primary truncate">{selectedDoc.tag}</span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex flex-col gap-0.5">
                          <span className="text-[10px] uppercase font-semibold text-slate-400 dark:text-slate-500">
                            {t("documents.inspector_label_versions")}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {t("documents.inspector_versions_sub", { count: selectedDoc.versionCount })}
                          </span>
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleOpenFile("inline")}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-primary text-white text-xs font-semibold hover:bg-primary/90 transition-all shadow-xs"
                        >
                          <span className="material-symbols-outlined text-[16px]">visibility</span>
                          <span>{t("documents.inspector_btn_view_original")}</span>
                        </button>
                        <button
                          onClick={() => handleOpenFile("attachment")}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-semibold border border-slate-200/80 dark:border-slate-700 transition-all"
                        >
                          <span className="material-symbols-outlined text-[16px]">download</span>
                          <span>{t("documents.inspector_btn_download")}</span>
                        </button>
                      </div>

                      {/* Version History List */}
                      <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-primary text-[16px]">
                              history
                            </span>
                            {t("documents.inspector_history_title")}
                          </span>
                          <button
                            onClick={() => {
                              setTargetDocId(selectedDoc.id);
                              setActiveTab("upload");
                            }}
                            className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-0.5"
                          >
                            <span className="material-symbols-outlined text-[13px]">add</span>
                            {t("documents.inspector_btn_add_version")}
                          </button>
                        </div>

                        {docVersions.length > 0 ? (
                          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                            {docVersions.map((v) => (
                              <div
                                key={v.id}
                                className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs flex items-center justify-between group hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                              >
                                <div className="flex flex-col min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                      v{v.version_number}
                                    </span>
                                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-primary/10 text-primary font-medium">
                                      {v.access_tag}
                                    </span>
                                  </div>
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    {formatBytes(v.size_bytes)} · {new Date(v.created_at).toLocaleDateString(currentLocale)}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1">
                                  <Tooltip title={t("documents.tooltip_view_version")}>
                                    <button
                                      onClick={() => handleOpenVersionFile(v.id, "inline")}
                                      className="p-1 rounded text-slate-400 hover:text-primary"
                                    >
                                      <span className="material-symbols-outlined text-[16px]">
                                        visibility
                                      </span>
                                    </button>
                                  </Tooltip>
                                  <Tooltip title={t("documents.tooltip_download_version")}>
                                    <button
                                      onClick={() => handleOpenVersionFile(v.id, "attachment")}
                                      className="p-1 rounded text-slate-400 hover:text-primary"
                                    >
                                      <span className="material-symbols-outlined text-[16px]">
                                        download
                                      </span>
                                    </button>
                                  </Tooltip>
                                  {docVersions.length > 1 && (
                                    <Tooltip title={t("documents.tooltip_delete_version")}>
                                      <button
                                        onClick={() =>
                                          handleDeleteVersion(selectedDoc.id, v.id, v.version_number)
                                        }
                                        className="p-1 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                                      >
                                        <span className="material-symbols-outlined text-[16px]">
                                          delete
                                        </span>
                                      </button>
                                    </Tooltip>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="p-4 text-center text-xs text-slate-400">
                            {loading ? t("common.loading") : t("documents.inspector_versions_sub", { count: selectedDoc.versionCount })}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800 p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                      <span className="material-symbols-outlined text-3xl text-slate-300 dark:text-slate-600">
                        find_in_page
                      </span>
                      <h4 className="font-semibold text-slate-700 dark:text-slate-300">{t("documents.inspector_no_selection_title")}</h4>
                      <p>{t("documents.inspector_no_selection_desc")}</p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: INGEST STUDIO & PIPELINE LIVE QUEUE */}
        {activeTab === "upload" && (
          <div className="space-y-6">
            {/* Visual 4-Stage Ingestion Pipeline Stepper */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800 mb-4">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[20px]">
                    account_tree
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {t("documents.pipeline_title")}
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 rounded-full border border-emerald-200/80 dark:border-emerald-800">
                  {t("documents.pipeline_online_badge")}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 flex items-center justify-center font-bold text-xs shrink-0">
                    1
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-slate-900 dark:text-slate-100">{t("documents.pipeline_step_1_title")}</h5>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {t("documents.pipeline_step_1_desc")}
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 flex items-center justify-center font-bold text-xs shrink-0">
                    2
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-slate-900 dark:text-slate-100">{t("documents.pipeline_step_2_title")}</h5>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {t("documents.pipeline_step_2_desc")}
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 flex items-center justify-center font-bold text-xs shrink-0">
                    3
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-slate-900 dark:text-slate-100">{t("documents.pipeline_step_3_title")}</h5>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {t("documents.pipeline_step_3_desc")}
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold text-xs shrink-0">
                    4
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-slate-900 dark:text-slate-100">{t("documents.pipeline_step_4_title")}</h5>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {t("documents.pipeline_step_4_desc")}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Ingestion Studio: Upload Form + Staging Queue */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Column: Dropzone & Settings (Col 7) */}
              <div className="lg:col-span-7 space-y-4 bg-white dark:bg-slate-900 p-5 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200/80 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">
                      upload_file
                    </span>
                    {t("documents.studio_upload_title")}
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{t("documents.studio_size_limit")}</span>
                </div>

                {/* Target document selection (New vs Version upgrade) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {t("documents.studio_target_label")}
                  </label>
                  <select
                    value={targetDocId}
                    onChange={(e) => setTargetDocId(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <option value="__new__">{t("documents.studio_target_new")}</option>
                    {docs.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {t("documents.studio_target_upgrade", { name: doc.name, next: doc.latestVersionNumber + 1 })}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Drag and Drop Zone */}
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2.5 ${
                    dragActive
                      ? "border-primary bg-primary/5 scale-[0.99]"
                      : "border-slate-300 dark:border-slate-700 hover:border-primary bg-slate-50/50 dark:bg-slate-800/40 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                  }`}
                >
                  <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shadow-2xs">
                    <span className="material-symbols-outlined text-3xl">cloud_upload</span>
                  </div>
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                      {t("documents.dropzone_title")}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {t("documents.dropzone_subtitle")}
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    accept=".pdf,.docx,.doc,.xlsx,.xls,.md,.txt,.json"
                    onChange={handleFileSelect}
                  />
                </div>

                {/* Access Tag Cards Selection */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {t("documents.access_tag_label")}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setUploadTag("internal")}
                      className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                        uploadTag === "internal"
                          ? "bg-blue-50/80 dark:bg-blue-950/40 border-blue-500 shadow-xs"
                          : "bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-xs text-blue-700 dark:text-blue-300">
                        <span className="material-symbols-outlined text-[16px]">apartment</span>
                        <span>{t("documents.tag_internal_title")}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t("documents.tag_internal_desc")}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setUploadTag("confidential")}
                      className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                        uploadTag === "confidential"
                          ? "bg-rose-50/80 dark:bg-rose-950/40 border-rose-500 shadow-xs"
                          : "bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-xs text-rose-700 dark:text-rose-300">
                        <span className="material-symbols-outlined text-[16px]">lock</span>
                        <span>{t("documents.tag_confidential_title")}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t("documents.tag_confidential_desc")}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setUploadTag("public")}
                      className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                        uploadTag === "public"
                          ? "bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-500 shadow-xs"
                          : "bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-xs text-emerald-700 dark:text-emerald-300">
                        <span className="material-symbols-outlined text-[16px]">public</span>
                        <span>{t("documents.tag_public_title")}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t("documents.tag_public_desc")}
                      </p>
                    </button>
                  </div>
                </div>

                {/* Staged Files List */}
                {stagedFiles.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {t("documents.staged_title", { count: stagedFiles.length })}
                      </span>
                      <button
                        onClick={() => setStagedFiles([])}
                        className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        {t("documents.clear_all_staged")}
                      </button>
                    </div>

                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {stagedFiles.map((file, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="material-symbols-outlined text-primary text-[18px]">
                              attachment
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{file.name}</p>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                {formatBytes(file.size)}
                              </p>
                            </div>
                          </div>
                          <button
                            onClick={() => removeStagedFile(idx)}
                            className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded"
                          >
                            <span className="material-symbols-outlined text-[16px]">close</span>
                          </button>
                        </div>
                      ))}
                    </div>

                    <button
                      onClick={handleStartBatchUpload}
                      disabled={isUploadingBatch}
                      className="w-full py-3 rounded-xl bg-primary hover:bg-primary/90 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs transition-all disabled:opacity-50"
                    >
                      {isUploadingBatch ? (
                        <>
                          <span className="material-symbols-outlined text-[18px] animate-spin">
                            sync
                          </span>
                          <span>{t("documents.btn_submitting_batch")}</span>
                        </>
                      ) : (
                        <>
                          <span className="material-symbols-outlined text-[18px]">
                            rocket_launch
                          </span>
                          <span>
                            {t("documents.btn_start_ingest_batch", { count: stagedFiles.length })}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Right Column: Live Ingestion Queue (Col 5) */}
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 p-5 rounded-2xl shadow-xs border border-slate-200/80 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200/80 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">
                      format_list_bulleted
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {t("documents.queue_title")}
                    </h3>
                  </div>
                  {jobs.length > 0 && (
                    <button
                      onClick={() => setJobs([])}
                      className="text-[11px] text-slate-500 dark:text-slate-400 hover:underline"
                    >
                      {t("documents.queue_clear")}
                    </button>
                  )}
                </div>

                {jobs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                    <span className="material-symbols-outlined text-3xl text-slate-300 dark:text-slate-600">
                      hourglass_empty
                    </span>
                    <p className="font-semibold text-slate-700 dark:text-slate-300">{t("documents.queue_empty_title")}</p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500">
                      {t("documents.queue_empty_desc")}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-0.5">
                    {jobs.map((job) => (
                      <div
                        key={job.jobId}
                        className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex flex-col gap-2.5 transition-all"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <h5
                              className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate"
                              title={job.filename}
                            >
                              {job.filename}
                            </h5>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {t("documents.job_started_at", { time: job.startedAt })}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <JobStatusBadge status={job.status} stage={job.stage} />
                            {(job.status === "pending" || job.status === "running") && (
                              <Tooltip title="Hủy tác vụ nạp này">
                                <button
                                  onClick={() => handleCancelJob(job.jobId, job.filename)}
                                  className="text-[11px] text-slate-400 hover:text-rose-500 p-0.5 rounded transition-colors"
                                >
                                  <span className="material-symbols-outlined text-[15px]">cancel</span>
                                </button>
                              </Tooltip>
                            )}
                          </div>
                        </div>

                        {/* Progress Bar */}
                        <div className="w-full">
                          <Progress
                            percent={job.status === "done" ? 100 : job.progress ?? 0}
                            status={
                              job.status === "failed"
                                ? "exception"
                                : job.status === "done"
                                ? "success"
                                : "active"
                            }
                            strokeColor={
                              job.status === "failed"
                                ? "#ef4444"
                                : { "0%": "#3b82f6", "100%": "#10b981" }
                            }
                            size="small"
                            showInfo={false}
                          />
                        </div>

                        {/* Status Message & Chunk Count */}
                        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="truncate pr-2">
                            {job.message ||
                              (job.status === "done"
                                ? t("documents.job_done_desc")
                                : "Đang xử lý...")}
                          </span>
                          {job.totalChunks ? (
                            <span className="shrink-0 font-medium text-[10px] bg-slate-200/60 dark:bg-slate-700/60 px-1.5 py-0.5 rounded text-slate-700 dark:text-slate-200">
                              {job.chunksProcessed
                                ? `${job.chunksProcessed}/${job.totalChunks}`
                                : `${job.totalChunks}`}{" "}
                              chunks
                            </span>
                          ) : null}
                        </div>

                        {job.status === "failed" && job.error && (
                          <div className="p-2 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 text-[11px]">
                            {t("documents.job_error_prefix", { error: job.error })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: OPENPROJECT SYNC */}
        {activeTab === "openproject" && (
          <div className="max-w-4xl mx-auto">
            <OpenProjectSyncCard projectId={activeProjectId || ""} />
          </div>
        )}
      </div>

      {/* Quick Upload Modal (Accessible from any tab via top right button) */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-2xl border border-slate-200/80 dark:border-slate-800 w-full max-w-lg space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-primary text-white flex items-center justify-center shadow-xs">
                  <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                </div>
                <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
                  {modalTargetDoc
                    ? t("documents.modal_title_version", { name: modalTargetDoc.name })
                    : t("documents.modal_title_new")}
                </h3>
              </div>
              <button
                onClick={() => setIsUploadModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <form onSubmit={handleModalUploadSubmit} className="space-y-4">
              <div
                onClick={() => document.getElementById("fileInputModalPrompt")?.click()}
                className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-primary rounded-xl p-6 text-center cursor-pointer bg-slate-50 dark:bg-slate-800/60 transition-colors space-y-2"
              >
                <span className="material-symbols-outlined text-primary text-4xl">upload_file</span>
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {modalFile ? modalFile.name : t("documents.modal_dropzone_prompt")}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{t("documents.modal_dropzone_limit")}</p>
                <input
                  id="fileInputModalPrompt"
                  type="file"
                  className="hidden"
                  accept=".pdf,.docx,.xlsx,.xls,.md,.txt,.json"
                  onChange={(e) => {
                    if (e.target.files?.[0]) setModalFile(e.target.files[0]);
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t("documents.access_tag_label")}
                </label>
                <select
                  value={modalTag}
                  onChange={(e) => setModalTag(e.target.value as AccessTag)}
                  className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer"
                >
                  <option value="internal">{t("documents.access_internal")}</option>
                  <option value="confidential">{t("documents.access_confidential")}</option>
                  <option value="public">{t("documents.access_public")}</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  {t("documents.modal_btn_cancel")}
                </button>
                <button
                  type="submit"
                  disabled={!modalFile || modalUploading}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-primary text-white hover:bg-primary/90 disabled:opacity-50 flex items-center gap-1.5 shadow-xs transition-all"
                >
                  {modalUploading && (
                    <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
                  )}
                  <span>{modalUploading ? t("documents.modal_btn_uploading") : t("documents.modal_btn_submit")}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
