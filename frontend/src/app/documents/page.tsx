"use client";

import { useState, useMemo, useEffect, useCallback, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { App, Modal, Tooltip, Progress } from "antd";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";
import { Breadcrumb } from "@/modules/shared/components/Breadcrumb";
import { Can } from "@/modules/shared/components/Can";
import { PageAccessGuard } from "@/modules/shared/components/PageAccessGuard";
import { useCan } from "@/modules/shared/auth/PermissionContext";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { useProjectRole } from "@/modules/projects/hooks/useProjectRole";
import { listProjectDocuments, getProjectStats } from "@/modules/projects/api/projectApi";
import {
  uploadDocument,
  getIngestStatus,
  listProjectIngestJobs,
  cancelIngestJob,
  reindexDocument,
  reindexAllDocuments,
} from "@/modules/ingest/api/ingestApi";
import {
  listVersions,
  getVersionUrl,
  deleteDocument,
  deleteDocumentVersion,
  getSystemDocumentsCatalog,
  importDocumentsToProject,
  type DocumentCatalogItem,
} from "@/modules/projects/api/documentApi";
import { useOpenProjectSync } from "@/modules/openproject/hooks/useOpenProjectSync";
import { OpenProjectSyncCard } from "@/modules/openproject/components/OpenProjectSyncCard";
import {
  listProjectMembers,
  listProjectTags,
  type ProjectMember,
  type AccessTagItem,
} from "@/modules/members/api/membersApi";
import { JobStatusBadge } from "@/modules/ingest/components/JobStatusBadge";
import type {
  DocumentSummary,
  DocumentVersion,
  IngestJobStatus,
  IngestJobStage,
} from "@/modules/shared/types/api";

interface DocItem {
  id: string;
  name: string;
  category: string;
  tag: string;
  tagType: string;
  size: string;
  author: string;
  date: string;
  rawDate?: string | null;
  status: "ready" | "indexing" | "error";
  format: "pdf" | "docx" | "md" | "json" | "xlsx" | "txt";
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

type DocumentsTab = "repository" | "upload" | "openproject";

function parseTabParam(raw: string | null): DocumentsTab | null {
  if (raw === "repository" || raw === "upload" || raw === "openproject") {
    return raw;
  }
  return null;
}

function DocumentsLoadingFallback() {
  const { t } = useTranslation();
  return (
    <div className="w-full p-3 sm:p-4 lg:p-6 flex items-center justify-center min-h-[60vh]">
      <div className="inline-flex items-center gap-2 text-xs text-on-surface-variant">
        <span className="material-symbols-outlined text-[20px] text-primary animate-spin">
          progress_activity
        </span>
        <span>{t("common.loading", "Đang tải...")}</span>
      </div>
    </div>
  );
}

function DocumentsPageContent() {
  const { message } = App.useApp();
  const { t, i18n } = useTranslation();
  const searchParams = useSearchParams();
  const { activeProjectId, activeProject } = useProjects();
  const currentLocale = i18n.language === "vi" ? "vi-VN" : "en-US";

  const initialTab = parseTabParam(searchParams.get("tab")) || "repository";
  const initialQuery = searchParams.get("q") || "";

  const [activeTab, setActiveTab] = useState<DocumentsTab>(initialTab);

  // RBAC permissions for active project
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const roleData = useProjectRole(members);
  const { can } = useCan();
  const canUpload = can("document:create") || roleData.canUpload;
  const canReindex = can("document:reindex") || roleData.canReindex;
  const canDeleteDocuments = can("document:delete") || roleData.canDeleteDocuments;
  const canManageOpenProject = can("openproject:sync") || roleData.canManageOpenProject;

  const fetchMembers = useCallback(async () => {
    if (!activeProjectId || !can("member:read")) return;
    try {
      const data = await listProjectMembers(activeProjectId);
      setMembers(data);
    } catch {
      // Gracefully fallback when project members endpoint is restricted
    }
  }, [activeProjectId, can]);

  // Documents & Stats
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<DocItem | null>(null);
  const [docVersions, setDocVersions] = useState<DocumentVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalChunks, setTotalChunks] = useState<number | null>(null);

  // View modes & filters
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [filterTag, setFilterTag] = useState<string>("all");
  const [filterFormat, setFilterFormat] = useState<string>("all");

  // Sync URL query params (?tab= & ?q=) when navigating via TopBar search or /ingest redirect
  const urlTab = searchParams.get("tab");
  const urlQuery = searchParams.get("q");
  useEffect(() => {
    const timer = setTimeout(() => {
      const parsedTab = parseTabParam(urlTab);
      if (parsedTab) {
        setActiveTab(parsedTab);
      } else if (urlQuery !== null) {
        setActiveTab("repository");
      }
      if (urlQuery !== null) {
        setSearchQuery(urlQuery);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [urlTab, urlQuery]);

  // Multi-file Staging for Ingest Studio
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [accessTags, setAccessTags] = useState<AccessTagItem[]>([]);
  const [uploadTag, setUploadTag] = useState<string>("internal");
  const [targetDocId, setTargetDocId] = useState<string>("__new__");
  const [isUploadingBatch, setIsUploadingBatch] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Live Ingest Jobs Queue
  const [jobs, setJobs] = useState<IngestJobEntry[]>([]);

  // Quick Modal Upload (from header button)
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [modalFile, setModalFile] = useState<File | null>(null);
  const [modalTag, setModalTag] = useState<string>("internal");
  const [modalTargetDoc, setModalTargetDoc] = useState<DocItem | null>(null);
  const [modalUploading, setModalUploading] = useState(false);

  // System Document Catalog Import
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [catalogDocs, setCatalogDocs] = useState<DocumentCatalogItem[]>([]);
  const [selectedCatalogIds, setSelectedCatalogIds] = useState<string[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState("");

  // Close custom modals on Escape key
  useEffect(() => {
    if (!isUploadModalOpen && !isImportModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isUploadModalOpen) setIsUploadModalOpen(false);
        if (isImportModalOpen) setIsImportModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isUploadModalOpen, isImportModalOpen]);

  // OpenProject Sync integration hook
  const { config: opConfig } = useOpenProjectSync(activeProjectId);

  const formatBytes = (bytes?: number) => {
    if (!bytes || bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  const getTagColorClass = (colorOrName?: string) => {
    const val = (colorOrName || "").toLowerCase();
    if (
      val.includes("error") ||
      val.includes("billing") ||
      val.includes("legal") ||
      val.includes("confidential") ||
      val.includes("rose")
    ) {
      return "bg-error-container text-on-error-container border border-error/20";
    }
    if (val.includes("warning") || val.includes("amber")) {
      return "bg-tertiary-fixed/60 text-on-tertiary-fixed border border-tertiary/20";
    }
    if (val.includes("info") || val.includes("tech") || val.includes("purple")) {
      return "bg-secondary-container/45 text-on-secondary-container border border-secondary/20";
    }
    if (val.includes("success") || val.includes("green") || val.includes("public")) {
      return "bg-secondary-container/30 text-secondary border border-secondary/20";
    }
    return "bg-primary-fixed text-on-primary-fixed border border-primary/20";
  };

  // Sync real documents & stats from backend
  const loadRealDocuments = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    try {
      const [realDocs, stats, tags]: [
        DocumentSummary[],
        { total_chunks?: number } | null,
        AccessTagItem[]
      ] = await Promise.all([
        listProjectDocuments(activeProjectId).catch(() => []),
        getProjectStats(activeProjectId).catch(() => null),
        listProjectTags(activeProjectId).catch(() => []),
      ]);

      if (tags && tags.length > 0 && tags[0]) {
        setAccessTags(tags);
        const firstTag = tags[0].name;
        setUploadTag((prev) => (tags.some((tag) => tag.name === prev) ? prev : firstTag));
        setModalTag((prev) => (tags.some((tag) => tag.name === prev) ? prev : firstTag));
      }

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

          const tagType: string = d.latest_access_tag || "internal";

          return {
            id: d.id,
            name: d.title,
            category: `v${d.latest_version_number || 1}`,
            tag: d.latest_access_tag || "internal",
            tagType,
            size: t("documents.status_indexed"),
            author: t("documents.system_author", "RAG System"),
            date: d.latest_uploaded_at
              ? new Date(d.latest_uploaded_at).toLocaleDateString(currentLocale)
              : t("documents.status_ready"),
            rawDate: d.latest_uploaded_at,
            status: "ready",
            format,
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
            filename: j.filename || t("documents.untitled_doc", "Tài liệu"),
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
  }, [activeProjectId, currentLocale, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadRealDocuments();
      loadProjectJobs();
      fetchMembers();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadRealDocuments, loadProjectJobs, fetchMembers]);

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
          if (job.status === "done" || job.status === "failed" || job.status === "cancelled") {
            return job;
          }
          try {
            const statusRes = await getIngestStatus(job.jobId);
            if (statusRes.status === "done") {
              hasCompleted = true;
              message.success(t("documents.toast_job_completed", { name: job.filename }));
            } else if (statusRes.status === "failed") {
              message.error(
                t("documents.toast_job_failed", {
                  name: job.filename,
                  error: statusRes.error || t("common.error_occurred", "Có lỗi xảy ra"),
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
  }, [jobs, loadRealDocuments, message, t]);

  const handleCancelJob = async (jobId: string, filename: string) => {
    try {
      await cancelIngestJob(jobId);
      message.info(t("documents.toast_job_cancelled", { name: filename }));
      setJobs((prev) =>
        prev.map((j) =>
          j.jobId === jobId
            ? {
                ...j,
                status: "cancelled",
                stage: "cancelled",
                message: t("documents.job_cancelled_by_user", "Đã hủy bỏ bởi người dùng"),
              }
            : j
        )
      );
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(
        errorMsg || t("documents.toast_job_cancel_failed", "Không thể hủy tiến trình")
      );
    }
  };

  // Open file in browser or download (pass targetDoc directly to avoid stale selectedDoc/docVersions race)
  const handleOpenFile = async (
    disposition: "inline" | "attachment",
    targetDoc?: DocItem
  ) => {
    const docToOpen = targetDoc || selectedDoc;
    if (!docToOpen) return;
    try {
      let versions =
        docToOpen.id === selectedDoc?.id && docVersions.length > 0 ? docVersions : [];
      if (versions.length === 0) {
        versions = await listVersions(docToOpen.id);
      }
      const latestVersion = versions[0];
      if (!latestVersion) {
        message.warning(t("documents.toast_no_version"));
        return;
      }
      const urlInfo = await getVersionUrl(docToOpen.id, latestVersion.id, disposition);
      if (urlInfo?.url) {
        window.open(urlInfo.url, "_blank", "noopener,noreferrer");
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(errorMsg || t("common.error_occurred", "Có lỗi xảy ra"));
    }
  };

  // Open specific version file
  const handleOpenVersionFile = async (
    versionId: string,
    disposition: "inline" | "attachment"
  ) => {
    if (!selectedDoc) return;
    try {
      const urlInfo = await getVersionUrl(selectedDoc.id, versionId, disposition);
      if (urlInfo?.url) {
        window.open(urlInfo.url, "_blank", "noopener,noreferrer");
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(errorMsg || t("common.error_occurred", "Có lỗi xảy ra"));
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
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : "";
          message.error(errorMsg || t("common.error_occurred", "Có lỗi xảy ra"));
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
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : "";
          message.error(errorMsg || t("common.error_occurred", "Có lỗi xảy ra"));
        }
      },
    });
  };

  // Reindex document from MinIO
  const handleReindexDocument = (docId: string, docName: string) => {
    Modal.confirm({
      title: t("documents.confirm_reindex_title", "Đánh chỉ mục lại từ MinIO (Reindex)"),
      content: t(
        "documents.confirm_reindex_content",
        "Hệ thống sẽ tải tệp gốc từ MinIO S3, phân tích lại cấu trúc bảng chuẩn và sinh lại vector embeddings. Bạn có muốn tiếp tục?",
        { name: docName }
      ),
      okText: t("documents.confirm_reindex_ok", "Bắt đầu Reindex"),
      cancelText: t("documents.modal_btn_cancel", "Hủy"),
      async onOk() {
        try {
          await reindexDocument(docId);
          message.success(
            t("documents.toast_reindex_started", "Đã gửi yêu cầu đánh chỉ mục lại từ MinIO")
          );
          setActiveTab("upload");
          await loadProjectJobs();
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : "";
          message.error(errorMsg || t("common.error_occurred", "Có lỗi xảy ra"));
        }
      },
    });
  };

  // Reindex all documents from MinIO
  const handleReindexAll = () => {
    Modal.confirm({
      title: t("documents.confirm_reindex_all_title", "Đánh chỉ mục lại TOÀN BỘ tài liệu"),
      content: t(
        "documents.confirm_reindex_all_content",
        "Hệ thống sẽ tải lại toàn bộ tệp gốc từ MinIO S3 trong dự án này, làm sạch cấu trúc dữ liệu và sinh lại vector embeddings. Quá trình này sẽ chạy dưới nền."
      ),
      okText: t("documents.confirm_reindex_all_ok", "Reindex toàn bộ"),
      cancelText: t("documents.modal_btn_cancel", "Hủy"),
      async onOk() {
        try {
          await reindexAllDocuments(activeProjectId || undefined);
          message.success(
            t(
              "documents.toast_reindex_all_started",
              "Đã khởi động tiến trình Reindex toàn bộ từ MinIO"
            )
          );
          setActiveTab("upload");
          await loadProjectJobs();
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : "";
          message.error(errorMsg || t("common.error_occurred", "Có lỗi xảy ra"));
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
              message:
                res.message ||
                t("documents.job_queued_msg", "Đang chờ trong hàng đợi..."),
              startedAt: new Date().toLocaleTimeString(currentLocale),
            },
            ...prev,
          ]);
        } catch (err: unknown) {
          const errorMsg = err instanceof Error ? err.message : "";
          message.error(`"${file.name}": ${errorMsg}`);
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
          message:
            res.message || t("documents.job_queued_msg", "Đang chờ trong hàng đợi..."),
          startedAt: new Date().toLocaleTimeString(currentLocale),
        },
        ...prev,
      ]);

      message.success(t("documents.toast_modal_queued", { name: fileName }));
      setActiveTab("upload");
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(errorMsg || t("common.error_occurred", "Có lỗi xảy ra"));
    } finally {
      setModalUploading(false);
    }
  };

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const data = await getSystemDocumentsCatalog();
      setCatalogDocs(data || []);
    } catch (err) {
      console.error("Failed to load catalog docs:", err);
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  const handleImportSubmit = async () => {
    if (!activeProjectId || selectedCatalogIds.length === 0) return;
    setIsImporting(true);
    try {
      const imported = await importDocumentsToProject(activeProjectId, selectedCatalogIds);
      message.success(t("documents.import_success", { count: imported.length }));
      setIsImportModalOpen(false);
      setSelectedCatalogIds([]);
      await loadRealDocuments();
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "";
      message.error(t("documents.import_error", { error: errorMsg }));
    } finally {
      setIsImporting(false);
    }
  };

  // Filtered documents list
  const filteredDocs = useMemo(() => {
    return docs.filter((item) => {
      const matchSearch =
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.tag.toLowerCase().includes(searchQuery.toLowerCase());

      const matchTag =
        filterTag === "all" || item.tagType.toLowerCase() === filterTag.toLowerCase();

      const matchFormat = filterFormat === "all" || item.format === filterFormat;

      return matchSearch && matchTag && matchFormat;
    });
  }, [docs, searchQuery, filterTag, filterFormat]);

  const handleClearFilters = () => {
    setSearchQuery("");
    setFilterTag("all");
    setFilterFormat("all");
  };

  const uniqueAccessTags = new Set(docs.map((d) => d.tagType)).size;

  // MD3 File icon selector helper
  const getFileBadgeIcon = (format: DocItem["format"]) => {
    switch (format) {
      case "pdf":
        return {
          icon: "picture_as_pdf",
          bg: "bg-error-container/60 text-error border-error/25",
        };
      case "docx":
        return {
          icon: "article",
          bg: "bg-primary-fixed text-on-primary-fixed border-primary/25",
        };
      case "xlsx":
        return {
          icon: "table_chart",
          bg: "bg-secondary-container/40 text-secondary border-secondary/25",
        };
      case "md":
        return {
          icon: "description",
          bg: "bg-tertiary-fixed/55 text-on-tertiary-fixed border-tertiary/25",
        };
      case "txt":
        return {
          icon: "text_snippet",
          bg: "bg-surface-container-high text-on-surface-variant border-outline-variant/30",
        };
      default:
        return {
          icon: "draft",
          bg: "bg-tertiary-fixed/40 text-tertiary border-tertiary/25",
        };
    }
  };

  return (
    <>
      <div className="w-full p-3 sm:p-4 lg:p-6">
        <div className="flex flex-col w-full gap-space-md">
          {/* Top Header Card with Dynamic Breadcrumb & Integrated Line Tabs */}
          <div className="flex flex-col gap-space-sm bg-surface-container-lowest p-3.5 sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-col gap-1">
                <Breadcrumb
                  separator="chevron"
                  items={[
                    { label: t("common.home", "Trang chủ"), href: "/", icon: "home" },
                    {
                      label: activeProject?.name || t("documents.breadcrumb_project", "Dự án"),
                      href: "/",
                    },
                    {
                      label: t(
                        "documents.breadcrumb_ingest",
                        "Kho tài liệu & Nạp tri thức"
                      ),
                    },
                  ]}
                />
                <div className="flex items-center gap-3 flex-wrap">
                  <h1 className="font-headline-lg text-lg sm:text-2xl text-on-surface font-bold tracking-tight">
                    {t("documents.page_title")}
                  </h1>
                  {activeProject && (
                    <span className="px-2 py-0.5 rounded-lg bg-primary-fixed text-on-primary-fixed font-code-sm text-xs font-semibold tracking-wide uppercase">
                      {activeProject.name}
                    </span>
                  )}
                </div>
                <p className="font-body-md text-xs sm:text-sm text-on-surface-variant">
                  {t("documents.page_subtitle")}
                </p>
              </div>

              {/* Header Action Buttons */}
              <div className="flex items-center flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => loadRealDocuments()}
                  className="h-9 px-3.5 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface border border-outline-variant/30 font-label-md text-xs font-medium flex items-center gap-1.5 transition-colors shadow-xs whitespace-nowrap"
                  title={t("documents.btn_refresh_tooltip")}
                >
                  <span
                    className={`material-symbols-outlined text-[18px] ${
                      loading ? "animate-spin text-primary" : "text-on-surface-variant"
                    }`}
                  >
                    sync
                  </span>
                  <span className="hidden sm:inline">{t("documents.btn_refresh")}</span>
                </button>

                <Can I="document:create">
                  <button
                    type="button"
                    onClick={() => {
                      loadCatalog();
                      setIsImportModalOpen(true);
                    }}
                    className="h-9 px-3.5 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface border border-outline-variant/30 font-label-md text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs whitespace-nowrap"
                    title={t("documents.btn_import_catalog")}
                  >
                    <span className="material-symbols-outlined text-[18px] text-primary">
                      library_add
                    </span>
                    <span>{t("documents.btn_import_catalog")}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="documents-quick-upload-btn"
                    onClick={() => {
                      setModalTargetDoc(null);
                      setModalFile(null);
                      setIsUploadModalOpen(true);
                    }}
                    className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs whitespace-nowrap"
                  >
                    <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                    <span>{t("documents.btn_quick_upload")}</span>
                  </button>
                </Can>
              </div>
            </div>

            {/* Line Tabs integrated inside Header Card */}
            <div className="flex items-center gap-4 sm:gap-6 border-b border-surface-container-high/60 mt-3 overflow-x-auto no-scrollbar">
              <button
                type="button"
                data-testid="documents-tab-repository"
                onClick={() => setActiveTab("repository")}
                className={`flex items-center gap-1.5 pb-2.5 px-1 font-label-md text-xs sm:text-sm font-semibold relative transition-all whitespace-nowrap ${
                  activeTab === "repository"
                    ? "text-primary after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">folder_data</span>
                <span>{t("documents.tab_repository")}</span>
                <span className="ml-1 px-1.5 py-0.2 rounded-full bg-primary-fixed text-on-primary-fixed font-code-sm text-[10px] font-bold">
                  {docs.length}
                </span>
              </button>

              <button
                type="button"
                data-testid="documents-tab-upload"
                onClick={() => setActiveTab("upload")}
                className={`flex items-center gap-1.5 pb-2.5 px-1 font-label-md text-xs sm:text-sm font-semibold relative transition-all whitespace-nowrap ${
                  activeTab === "upload"
                    ? "text-primary after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">rocket_launch</span>
                <span>{t("documents.tab_upload_pipeline")}</span>
                {jobs.some((j) => j.status === "pending" || j.status === "running") && (
                  <span className="w-2 h-2 rounded-full bg-primary animate-ping" />
                )}
              </button>

              <button
                type="button"
                data-testid="documents-tab-openproject"
                onClick={() => setActiveTab("openproject")}
                className={`flex items-center gap-1.5 pb-2.5 px-1 font-label-md text-xs sm:text-sm font-semibold relative transition-all whitespace-nowrap ${
                  activeTab === "openproject"
                    ? "text-primary after:content-[''] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">sync_alt</span>
                <span>{t("documents.tab_openproject")}</span>
                {opConfig?.is_active && (
                  <span className="w-2 h-2 rounded-full bg-secondary animate-pulse" />
                )}
              </button>
            </div>
          </div>

          {/* 4 Quick Metric Cards matching /members design */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-space-md">
            {/* Card 1: Total Documents */}
            <div className="p-space-md bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-xs text-on-surface-variant">
                  {t("documents.stat_total_docs")}
                </span>
                <span
                  data-testid="stat-total-docs"
                  className="font-headline-lg text-2xl font-bold text-on-surface mt-1"
                >
                  {docs.length}
                </span>
                <span className="font-body-sm text-[11px] text-secondary flex items-center gap-1 mt-1">
                  <span className="material-symbols-outlined text-[14px]">verified</span>
                  {t("documents.stat_synced")}
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]">folder_open</span>
              </div>
            </div>

            {/* Card 2: Vector Chunks (384-dim SBERT) */}
            <div className="p-space-md bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-xs text-on-surface-variant">
                  {t("documents.stat_vector_chunks")}
                </span>
                <span
                  data-testid="stat-total-chunks"
                  className="font-headline-lg text-2xl font-bold text-primary mt-1"
                >
                  {totalChunks !== null ? totalChunks.toLocaleString(currentLocale) : "0"}
                </span>
                <span className="font-body-sm text-[11px] text-primary flex items-center gap-1 mt-1">
                  <span className="material-symbols-outlined text-[14px]">hub</span>
                  {t("documents.stat_dim_sbert")}
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]">hub</span>
              </div>
            </div>

            {/* Card 3: RBAC Security Permissions */}
            <div className="p-space-md bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-xs text-on-surface-variant">
                  {t("documents.stat_permission_groups")}
                </span>
                <span className="font-headline-lg text-2xl font-bold text-on-surface mt-1">
                  {uniqueAccessTags} {t("documents.stat_groups_unit")}
                </span>
                <span className="font-body-sm text-[11px] text-tertiary flex items-center gap-1 mt-1">
                  <span className="material-symbols-outlined text-[14px]">shield</span>
                  {t("documents.stat_rbac_active")}
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-tertiary-fixed/50 text-on-tertiary-fixed flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]">lock</span>
              </div>
            </div>

            {/* Card 4: Storage & Pipeline */}
            <div className="p-space-md bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-xs text-on-surface-variant">
                  {t("documents.stat_storage_pipeline")}
                </span>
                <span className="font-headline-lg text-2xl font-bold text-primary mt-1">
                  {t("documents.storage_provider", "MinIO S3")}
                </span>
                <span className="font-body-sm text-[11px] text-primary flex items-center gap-1 mt-1">
                  <span className="material-symbols-outlined text-[14px]">cloud_done</span>
                  {t("documents.stat_auto_chunking")}
                </span>
              </div>
              <div className="w-10 h-10 rounded-lg bg-secondary-container/40 text-secondary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]">cloud_done</span>
              </div>
            </div>
          </div>

          {/* TAB 1: REPOSITORY */}
          {activeTab === "repository" && (
            <div className="space-y-4">
              {/* Filter & Search Bar */}
              <div className="bg-surface-container-lowest p-3.5 sm:p-4 rounded-xl shadow-xs border border-outline-variant/30">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 flex-1">
                    {/* Search box */}
                    <div className="relative min-w-[220px] flex-1">
                      <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[18px]">
                        search
                      </span>
                      <input
                        data-testid="documents-search-input"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-8 py-2 rounded-lg bg-surface-container-high text-xs sm:text-sm text-on-surface placeholder:text-outline focus:outline-none focus:ring-1 focus:ring-primary border border-outline-variant/30 transition-colors"
                        placeholder={t("documents.search_placeholder")}
                        type="text"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          aria-label={t("common.clear", "Xóa")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface"
                        >
                          <span className="material-symbols-outlined text-[16px]">close</span>
                        </button>
                      )}
                    </div>

                    {/* Filter Access Tag */}
                    <div className="flex items-center gap-1.5 bg-surface-container-high px-3 py-2 rounded-lg border border-outline-variant/30 text-xs">
                      <span className="text-on-surface-variant font-medium">
                        {t("documents.filter_access")}
                      </span>
                      <select
                        value={filterTag}
                        onChange={(e) => setFilterTag(e.target.value)}
                        className="bg-transparent text-on-surface font-semibold focus:outline-none cursor-pointer"
                      >
                        <option value="all">{t("documents.all_access")}</option>
                        {accessTags.map((tItem) => (
                          <option key={tItem.id} value={tItem.name}>
                            {tItem.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Filter Format */}
                    <div className="flex items-center gap-1.5 bg-surface-container-high px-3 py-2 rounded-lg border border-outline-variant/30 text-xs">
                      <span className="text-on-surface-variant font-medium">
                        {t("documents.filter_format")}
                      </span>
                      <select
                        value={filterFormat}
                        onChange={(e) => setFilterFormat(e.target.value)}
                        className="bg-transparent text-on-surface font-semibold focus:outline-none cursor-pointer"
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
                  <div className="flex items-center justify-between lg:justify-end gap-3 pt-2 lg:pt-0 border-t lg:border-t-0 border-outline-variant/20">
                    <span className="text-xs text-on-surface-variant font-medium">
                      {t("documents.docs_count_ratio", {
                        shown: filteredDocs.length,
                        total: docs.length,
                      })}
                    </span>

                    {docs.length > 0 && (
                      <Can I="document:reindex">
                        <button
                          type="button"
                          onClick={handleReindexAll}
                          className="px-2.5 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface text-xs font-medium flex items-center gap-1.5 border border-outline-variant/30 transition-colors whitespace-nowrap"
                          title={t(
                            "documents.reindex_all_title",
                            "Đánh chỉ mục lại toàn bộ tài liệu từ MinIO S3"
                          )}
                        >
                          <span className="material-symbols-outlined text-[16px] text-tertiary">
                            sync
                          </span>
                          <span className="hidden sm:inline">
                            {t("documents.reindex_all_btn", "Reindex từ MinIO")}
                          </span>
                        </button>
                      </Can>
                    )}

                    <div className="flex items-center p-0.5 bg-surface-container-high rounded-lg border border-outline-variant/30">
                      <button
                        type="button"
                        onClick={() => setViewMode("table")}
                        className={`p-1.5 rounded-md transition-colors ${
                          viewMode === "table"
                            ? "bg-surface-container-lowest text-primary shadow-xs"
                            : "text-on-surface-variant hover:text-on-surface"
                        }`}
                        title={t("documents.view_table_title")}
                      >
                        <span className="material-symbols-outlined text-[18px]">table_rows</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("grid")}
                        className={`p-1.5 rounded-md transition-colors ${
                          viewMode === "grid"
                            ? "bg-surface-container-lowest text-primary shadow-xs"
                            : "text-on-surface-variant hover:text-on-surface"
                        }`}
                        title={t("documents.view_grid_title")}
                      >
                        <span className="material-symbols-outlined text-[18px]">grid_view</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Empty Repository State */}
              {docs.length === 0 && !loading ? (
                <div className="bg-surface-container-lowest rounded-xl p-12 text-center border border-outline-variant/30 flex flex-col items-center justify-center gap-4">
                  <div className="w-16 h-16 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                    <span className="material-symbols-outlined text-3xl">upload_file</span>
                  </div>
                  <div className="max-w-md">
                    <h3 className="text-lg font-bold text-on-surface">
                      {t("documents.empty_repo_title")}
                    </h3>
                    <p className="text-xs text-on-surface-variant mt-1.5 leading-relaxed">
                      {t("documents.empty_repo_desc")}
                    </p>
                  </div>
                  <Can I="document:create">
                    <button
                      type="button"
                      onClick={() => setActiveTab("upload")}
                      className="px-5 py-2.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-semibold text-xs flex items-center gap-2 shadow-xs transition-colors"
                    >
                      <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                      <span>{t("documents.empty_repo_cta")}</span>
                    </button>
                  </Can>
                </div>
              ) : docs.length > 0 && filteredDocs.length === 0 ? (
                /* Empty Filter Match State */
                <div
                  data-testid="documents-empty-filter"
                  className="bg-surface-container-lowest rounded-xl p-10 text-center border border-outline-variant/30 flex flex-col items-center justify-center gap-3"
                >
                  <div className="w-14 h-14 rounded-xl bg-surface-container-high text-on-surface-variant flex items-center justify-center">
                    <span className="material-symbols-outlined text-3xl">search_off</span>
                  </div>
                  <div className="max-w-md space-y-1">
                    <h3 className="text-sm sm:text-base font-bold text-on-surface">
                      {t(
                        "documents.empty_filter_title",
                        "Không tìm thấy tài liệu phù hợp bộ lọc"
                      )}
                    </h3>
                    <p className="text-xs text-on-surface-variant leading-relaxed">
                      {t(
                        "documents.empty_filter_desc",
                        "Thử thay đổi từ khóa tìm kiếm, thẻ bảo mật hoặc định dạng tệp để xem thêm tài liệu."
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="px-4 py-2 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface text-xs font-semibold border border-outline-variant/30 transition-colors inline-flex items-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[16px]">filter_alt_off</span>
                    <span>{t("documents.btn_clear_filters", "Xóa bộ lọc")}</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Main Documents Content (Col 8) */}
                  <div className="lg:col-span-8 flex flex-col bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 overflow-hidden">
                    {viewMode === "table" ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-surface-container-low text-xs text-on-surface-variant border-b border-surface-container-high/60">
                              <th className="py-3 px-3.5 font-semibold text-on-surface">
                                {t("documents.col_name")}
                              </th>
                              <th className="py-3 px-3 font-semibold text-on-surface">
                                {t("documents.col_access")}
                              </th>
                              <th className="py-3 px-3 font-semibold text-on-surface">
                                {t("documents.col_version")}
                              </th>
                              <th className="py-3 px-3 font-semibold text-on-surface">
                                {t("documents.col_date")}
                              </th>
                              <th className="py-3 px-3 font-semibold text-on-surface">
                                {t("documents.col_ai_status")}
                              </th>
                              <th className="py-3 px-3.5 text-right font-semibold text-on-surface">
                                {t("documents.col_actions")}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="text-xs divide-y divide-outline-variant/20 text-on-surface">
                            {filteredDocs.map((item) => {
                              const isSelected = selectedDoc?.id === item.id;
                              const badge = getFileBadgeIcon(item.format);
                              return (
                                <tr
                                  key={item.id}
                                  data-testid={`document-row-${item.id}`}
                                  onClick={() => setSelectedDoc(item)}
                                  className={`cursor-pointer transition-colors ${
                                    isSelected
                                      ? "bg-primary/5 border-l-2 border-primary"
                                      : "hover:bg-surface-container-high/40"
                                  }`}
                                >
                                  <td className="py-3.5 px-3.5">
                                    <div className="flex items-center gap-2.5">
                                      <div
                                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${badge.bg}`}
                                      >
                                        <span className="material-symbols-outlined text-[20px]">
                                          {badge.icon}
                                        </span>
                                      </div>
                                      <div className="flex flex-col min-w-0 max-w-[220px]">
                                        <span
                                          className={`font-semibold truncate text-xs ${
                                            isSelected ? "text-primary" : "text-on-surface"
                                          }`}
                                        >
                                          {item.name}
                                        </span>
                                        <span className="text-[11px] text-on-surface-variant truncate">
                                          v{item.latestVersionNumber} · {item.size}
                                        </span>
                                      </div>
                                    </div>
                                  </td>

                                  <td className="py-3.5 px-3">
                                    <span
                                      className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap ${getTagColorClass(
                                        item.tagType
                                      )}`}
                                    >
                                      {item.tagType === "confidential" && (
                                        <span className="material-symbols-outlined text-[13px]">
                                          lock
                                        </span>
                                      )}
                                      {item.tag}
                                    </span>
                                  </td>

                                  <td className="py-3.5 px-3 font-code-sm font-semibold whitespace-nowrap">
                                    v{item.latestVersionNumber}{" "}
                                    <span className="text-on-surface-variant font-normal font-sans">
                                      (
                                      {t("documents.version_count_suffix", {
                                        count: item.versionCount,
                                      })}
                                      )
                                    </span>
                                  </td>

                                  <td className="py-3.5 px-3 text-on-surface-variant font-medium whitespace-nowrap">
                                    {item.date}
                                  </td>

                                  <td className="py-3.5 px-3">
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-secondary-container/30 text-secondary border border-secondary/20 text-[11px] font-semibold whitespace-nowrap">
                                      <span className="material-symbols-outlined text-[13px]">
                                        check_circle
                                      </span>
                                      {t("documents.status_indexed")}
                                    </span>
                                  </td>

                                  <td className="py-3.5 px-3.5 text-right">
                                    <div className="inline-flex items-center gap-1">
                                      <Tooltip title={t("documents.tooltip_view_original")}>
                                        <button
                                          type="button"
                                          data-testid={`document-preview-${item.id}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedDoc(item);
                                            void handleOpenFile("inline", item);
                                          }}
                                          className="p-1.5 rounded-lg hover:bg-surface-container-high text-primary transition-colors"
                                        >
                                          <span className="material-symbols-outlined text-[18px]">
                                            visibility
                                          </span>
                                        </button>
                                      </Tooltip>

                                      <Can I="document:create">
                                        <Tooltip title={t("documents.tooltip_upload_version")}>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setSelectedDoc(item);
                                              setTargetDocId(item.id);
                                              setActiveTab("upload");
                                            }}
                                            className="p-1.5 rounded-lg hover:bg-surface-container-high text-primary transition-colors"
                                          >
                                            <span className="material-symbols-outlined text-[18px]">
                                              upgrade
                                            </span>
                                          </button>
                                        </Tooltip>
                                      </Can>

                                      <Can I="document:reindex">
                                        <Tooltip
                                          title={t(
                                            "documents.tooltip_reindex_doc",
                                            "Đánh chỉ mục lại từ MinIO (Reindex)"
                                          )}
                                        >
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleReindexDocument(item.id, item.name);
                                            }}
                                            className="p-1.5 rounded-lg hover:bg-surface-container-high text-tertiary transition-colors"
                                          >
                                            <span className="material-symbols-outlined text-[18px]">
                                              sync
                                            </span>
                                          </button>
                                        </Tooltip>
                                      </Can>

                                      <Can I="document:delete">
                                        <Tooltip title={t("documents.tooltip_delete_doc")}>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleDeleteDocument(item.id, item.name);
                                            }}
                                            className="p-1.5 rounded-lg hover:bg-error-container/40 text-outline hover:text-error transition-colors"
                                          >
                                            <span className="material-symbols-outlined text-[18px]">
                                              delete
                                            </span>
                                          </button>
                                        </Tooltip>
                                      </Can>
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
                              className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                                isSelected
                                  ? "bg-primary/5 border-primary/40 shadow-xs"
                                  : "bg-surface-container-lowest border-outline-variant/30 hover:border-primary/40 hover:bg-surface-container-high/30"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border ${badge.bg}`}
                                  >
                                    <span className="material-symbols-outlined text-[22px]">
                                      {badge.icon}
                                    </span>
                                  </div>
                                  <div className="min-w-0">
                                    <h4 className="font-semibold text-xs text-on-surface truncate">
                                      {item.name}
                                    </h4>
                                    <p className="text-[11px] text-on-surface-variant">
                                      v{item.latestVersionNumber} (
                                      {t("documents.version_count_suffix", {
                                        count: item.versionCount,
                                      })}
                                      ) · {item.date}
                                    </p>
                                  </div>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold shrink-0 ${getTagColorClass(
                                    item.tagType
                                  )}`}
                                >
                                  {item.tag}
                                </span>
                              </div>

                              <div className="flex items-center justify-between pt-2 border-t border-outline-variant/20 text-xs">
                                <span className="inline-flex items-center gap-1 text-secondary font-semibold text-[11px]">
                                  <span className="material-symbols-outlined text-[13px]">
                                    check_circle
                                  </span>
                                  {t("documents.status_ready")}
                                </span>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedDoc(item);
                                      void handleOpenFile("inline", item);
                                    }}
                                    className="p-1 text-outline hover:text-primary"
                                    title={t("documents.tooltip_view_original")}
                                  >
                                    <span className="material-symbols-outlined text-[18px]">
                                      visibility
                                    </span>
                                  </button>
                                  {canUpload && (
                                    <Can I="document:create">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedDoc(item);
                                          setTargetDocId(item.id);
                                          setActiveTab("upload");
                                        }}
                                        className="p-1 text-outline hover:text-primary"
                                        title={t("documents.tooltip_upload_version")}
                                      >
                                        <span className="material-symbols-outlined text-[18px]">
                                          upgrade
                                        </span>
                                      </button>
                                    </Can>
                                  )}
                                  {canReindex && (
                                    <Can I="document:reindex">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleReindexDocument(item.id, item.name);
                                        }}
                                        className="p-1 text-outline hover:text-tertiary"
                                        title={t(
                                          "documents.tooltip_reindex_doc",
                                          "Đánh chỉ mục lại từ MinIO (Reindex)"
                                        )}
                                      >
                                        <span className="material-symbols-outlined text-[18px]">
                                          sync
                                        </span>
                                      </button>
                                    </Can>
                                  )}
                                  {canDeleteDocuments && (
                                    <Can I="document:delete">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteDocument(item.id, item.name);
                                        }}
                                        className="p-1 text-outline hover:text-error"
                                        title={t("documents.tooltip_delete_doc")}
                                      >
                                        <span className="material-symbols-outlined text-[18px]">
                                          delete
                                        </span>
                                      </button>
                                    </Can>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Table Footer */}
                    <div className="p-3.5 bg-surface-container-low flex items-center justify-between border-t border-surface-container-high/60 text-xs text-on-surface-variant">
                      <span>
                        {t("documents.table_footer_showing", {
                          shown: filteredDocs.length,
                          total: docs.length,
                        })}
                      </span>
                      <span className="font-semibold text-primary">
                        {t("documents.table_footer_status")}
                      </span>
                    </div>
                  </div>

                  {/* Document Details & Version History Inspector (Col 4) */}
                  <div className="lg:col-span-4 flex flex-col gap-4">
                    {selectedDoc ? (
                      <div className="bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 p-4 sm:p-5 flex flex-col gap-4">
                        {/* Title & Badge */}
                        <div className="flex items-center justify-between pb-3 border-b border-surface-container-high/60">
                          <div className="flex items-center gap-2">
                            <span className="material-symbols-outlined text-primary text-[20px]">
                              description
                            </span>
                            <span className="text-sm font-bold text-on-surface">
                              {t("documents.inspector_title")}
                            </span>
                          </div>
                          <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-secondary-container/30 text-secondary font-semibold border border-secondary/20">
                            {t("documents.inspector_hnsw")}
                          </span>
                        </div>

                        {/* Header file info */}
                        <div className="p-3 rounded-xl bg-surface-container-high/40 border border-outline-variant/20 flex items-center gap-3">
                          <div
                            className={`w-11 h-11 rounded-lg flex items-center justify-center shrink-0 border ${
                              getFileBadgeIcon(selectedDoc.format).bg
                            }`}
                          >
                            <span className="material-symbols-outlined text-[24px]">
                              {getFileBadgeIcon(selectedDoc.format).icon}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-bold text-xs text-on-surface truncate">
                              {selectedDoc.name}
                            </h4>
                            <p className="text-[11px] text-on-surface-variant mt-0.5">
                              {t("documents.inspector_latest_ver", {
                                version: selectedDoc.latestVersionNumber,
                                date: selectedDoc.date,
                              })}
                            </p>
                          </div>
                        </div>

                        {/* Metadata Grid */}
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="p-2.5 rounded-xl bg-surface-container-high/40 border border-outline-variant/20 flex flex-col gap-0.5">
                            <span className="text-[10px] uppercase font-semibold text-on-surface-variant">
                              {t("documents.inspector_label_access")}
                            </span>
                            <span className="font-semibold text-primary truncate">
                              {selectedDoc.tag}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-surface-container-high/40 border border-outline-variant/20 flex flex-col gap-0.5">
                            <span className="text-[10px] uppercase font-semibold text-on-surface-variant">
                              {t("documents.inspector_label_versions")}
                            </span>
                            <span className="font-semibold text-on-surface">
                              {t("documents.inspector_versions_sub", {
                                count: selectedDoc.versionCount,
                              })}
                            </span>
                          </div>
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleOpenFile("inline", selectedDoc)}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition-colors shadow-xs"
                          >
                            <span className="material-symbols-outlined text-[16px]">
                              visibility
                            </span>
                            <span>{t("documents.inspector_btn_view_original")}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenFile("attachment", selectedDoc)}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-surface-container-high hover:bg-surface-variant text-on-surface text-xs font-semibold border border-outline-variant/30 transition-colors shadow-xs"
                          >
                            <span className="material-symbols-outlined text-[16px]">download</span>
                            <span>{t("documents.inspector_btn_download")}</span>
                          </button>
                        </div>

                        {/* Version History List */}
                        <div className="space-y-2 pt-2 border-t border-surface-container-high/60">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-on-surface flex items-center gap-1.5">
                              <span className="material-symbols-outlined text-primary text-[16px]">
                                history
                              </span>
                              {t("documents.inspector_history_title")}
                            </span>
                            <Can I="document:create">
                              <button
                                type="button"
                                onClick={() => {
                                  setTargetDocId(selectedDoc.id);
                                  setActiveTab("upload");
                                }}
                                className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-0.5"
                              >
                                <span className="material-symbols-outlined text-[13px]">add</span>
                                {t("documents.inspector_btn_add_version")}
                              </button>
                            </Can>
                          </div>

                          {docVersions.length > 0 ? (
                            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                              {docVersions.map((v) => (
                                <div
                                  key={v.id}
                                  className="p-2.5 rounded-xl bg-surface-container-high/40 border border-outline-variant/20 text-xs flex items-center justify-between group hover:bg-surface-container-high transition-colors"
                                >
                                  <div className="flex flex-col min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="font-code-sm font-bold text-on-surface">
                                        v{v.version_number}
                                      </span>
                                      <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-primary-fixed text-on-primary-fixed font-semibold">
                                        {v.access_tag}
                                      </span>
                                    </div>
                                    <span className="text-[11px] text-on-surface-variant mt-0.5">
                                      {formatBytes(v.size_bytes)} ·{" "}
                                      {new Date(v.created_at).toLocaleDateString(currentLocale)}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1">
                                    <Tooltip title={t("documents.tooltip_view_version")}>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenVersionFile(v.id, "inline")}
                                        className="p-1 rounded text-outline hover:text-primary transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[16px]">
                                          visibility
                                        </span>
                                      </button>
                                    </Tooltip>
                                    <Tooltip title={t("documents.tooltip_download_version")}>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenVersionFile(v.id, "attachment")}
                                        className="p-1 rounded text-outline hover:text-primary transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[16px]">
                                          download
                                        </span>
                                      </button>
                                    </Tooltip>
                                    {docVersions.length > 1 && (
                                      <Can I="document:delete">
                                        <Tooltip title={t("documents.tooltip_delete_version")}>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleDeleteVersion(
                                                selectedDoc.id,
                                                v.id,
                                                v.version_number
                                              )
                                            }
                                            className="p-1 rounded text-outline hover:text-error transition-colors"
                                          >
                                            <span className="material-symbols-outlined text-[16px]">
                                              delete
                                            </span>
                                          </button>
                                        </Tooltip>
                                      </Can>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="p-4 text-center text-xs text-on-surface-variant">
                              {loading
                                ? t("common.loading")
                                : t("documents.inspector_versions_sub", {
                                    count: selectedDoc.versionCount,
                                  })}
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 p-8 text-center text-xs text-on-surface-variant flex flex-col items-center gap-2">
                        <span className="material-symbols-outlined text-3xl text-outline">
                          find_in_page
                        </span>
                        <h4 className="font-semibold text-on-surface">
                          {t("documents.inspector_no_selection_title")}
                        </h4>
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
              <div className="bg-surface-container-lowest p-5 rounded-xl shadow-xs border border-outline-variant/30">
                <div className="flex items-center justify-between pb-3 border-b border-surface-container-high/60 mb-4 flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">
                      account_tree
                    </span>
                    <span className="text-sm font-bold text-on-surface">
                      {t("documents.pipeline_title")}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-secondary bg-secondary-container/30 px-2.5 py-0.5 rounded-full border border-secondary/20">
                    {t("documents.pipeline_online_badge")}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl bg-surface-container-high/40 border border-outline-variant/20 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-xs shrink-0">
                      1
                    </div>
                    <div>
                      <h5 className="font-bold text-xs text-on-surface">
                        {t("documents.pipeline_step_1_title")}
                      </h5>
                      <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                        {t("documents.pipeline_step_1_desc")}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-surface-container-high/40 border border-outline-variant/20 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-secondary-container/45 text-on-secondary-container flex items-center justify-center font-bold text-xs shrink-0">
                      2
                    </div>
                    <div>
                      <h5 className="font-bold text-xs text-on-surface">
                        {t("documents.pipeline_step_2_title")}
                      </h5>
                      <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                        {t("documents.pipeline_step_2_desc")}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-surface-container-high/40 border border-outline-variant/20 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-tertiary-fixed/50 text-on-tertiary-fixed flex items-center justify-center font-bold text-xs shrink-0">
                      3
                    </div>
                    <div>
                      <h5 className="font-bold text-xs text-on-surface">
                        {t("documents.pipeline_step_3_title")}
                      </h5>
                      <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                        {t("documents.pipeline_step_3_desc")}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-surface-container-high/40 border border-outline-variant/20 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-secondary-container/30 text-secondary flex items-center justify-center font-bold text-xs shrink-0">
                      4
                    </div>
                    <div>
                      <h5 className="font-bold text-xs text-on-surface">
                        {t("documents.pipeline_step_4_title")}
                      </h5>
                      <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                        {t("documents.pipeline_step_4_desc")}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Ingestion Studio: Upload Form + Staging Queue */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left Column: Dropzone & Settings (Col 7) */}
                <Can
                  I="document:create"
                  fallback={
                    <div
                      data-testid="viewer-upload-locked"
                      className="lg:col-span-7 bg-surface-container-lowest p-8 rounded-xl shadow-xs border border-outline-variant/30 text-center flex flex-col items-center justify-center gap-3"
                    >
                      <div className="w-12 h-12 rounded-xl bg-surface-container-high text-on-surface-variant flex items-center justify-center">
                        <span className="material-symbols-outlined text-2xl text-outline">
                          lock
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-on-surface">
                        {t("documents.viewer_upload_locked_title", "Quyền chỉ xem (Viewer)")}
                      </h3>
                      <p className="text-xs text-on-surface-variant max-w-sm">
                        {t(
                          "documents.viewer_upload_locked_desc",
                          "Bạn đang có quyền Viewer trong dự án này nên không thể tải lên tài liệu mới. Vui lòng liên hệ Quản trị viên nếu cần cấp quyền Editor."
                        )}
                      </p>
                    </div>
                  }
                >
                  <div className="lg:col-span-7 space-y-4 bg-surface-container-lowest p-5 rounded-xl shadow-xs border border-outline-variant/30">
                    <div className="flex items-center justify-between pb-2 border-b border-surface-container-high/60">
                      <h3 className="text-sm font-bold text-on-surface flex items-center gap-2">
                        <span className="material-symbols-outlined text-primary text-[20px]">
                          upload_file
                        </span>
                        {t("documents.studio_upload_title")}
                      </h3>
                      <span className="text-xs text-on-surface-variant">
                        {t("documents.studio_size_limit")}
                      </span>
                    </div>

                    {/* Target document selection */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-on-surface">
                        {t("documents.studio_target_label")}
                      </label>
                      <select
                        data-testid="ingest-target-select"
                        value={targetDocId}
                        onChange={(e) => setTargetDocId(e.target.value)}
                        className="w-full p-2.5 rounded-lg bg-surface-container-high border border-outline-variant/30 text-xs font-semibold text-on-surface focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                      >
                        <option value="__new__">{t("documents.studio_target_new")}</option>
                        {docs.map((doc) => (
                          <option key={doc.id} value={doc.id}>
                            {t("documents.studio_target_upgrade", {
                              name: doc.name,
                              next: doc.latestVersionNumber + 1,
                            })}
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
                      className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2.5 ${
                        dragActive
                          ? "border-primary bg-primary/5 scale-[0.99]"
                          : "border-outline-variant/40 hover:border-primary bg-surface-container-high/20 hover:bg-surface-container-high/50"
                      }`}
                    >
                      <div className="w-14 h-14 rounded-xl bg-primary/10 text-primary flex items-center justify-center shadow-2xs">
                        <span className="material-symbols-outlined text-3xl">cloud_upload</span>
                      </div>
                      <div>
                        <p className="text-xs sm:text-sm font-bold text-on-surface">
                          {t("documents.dropzone_title")}
                        </p>
                        <p className="text-[11px] text-on-surface-variant mt-1">
                          {t("documents.dropzone_subtitle")}
                        </p>
                      </div>
                      <input
                        ref={fileInputRef}
                        data-testid="ingest-file-input"
                        type="file"
                        multiple
                        className="hidden"
                        accept=".pdf,.docx,.doc,.xlsx,.xls,.md,.txt,.json"
                        onChange={handleFileSelect}
                      />
                    </div>

                    {/* Access Tag Cards Selection */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-on-surface">
                          {t("documents.access_tag_label")}
                        </label>
                        <span className="text-[11px] text-on-surface-variant">
                          {t("documents.access_tag_annotation")}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {accessTags.map((tag) => {
                          const isSelected = uploadTag === tag.name;
                          return (
                            <button
                              key={tag.id}
                              type="button"
                              data-testid={`ingest-tag-${tag.name}`}
                              onClick={() => setUploadTag(tag.name)}
                              className={`p-3 rounded-xl border text-left flex flex-col justify-between gap-1.5 transition-all ${
                                isSelected
                                  ? "bg-primary-fixed/20 border-primary ring-1 ring-primary shadow-xs"
                                  : "bg-surface-container-high/40 border-outline-variant/30 hover:border-outline-variant text-on-surface"
                              }`}
                            >
                              <div>
                                <div className="flex items-center justify-between gap-1 mb-1">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${getTagColorClass(
                                      tag.color || tag.name
                                    )}`}
                                  >
                                    {tag.name}
                                  </span>
                                  {isSelected && (
                                    <span className="material-symbols-outlined text-primary text-[16px]">
                                      check_circle
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-on-surface-variant leading-relaxed line-clamp-3">
                                  {tag.description}
                                </p>
                              </div>
                              <span className="text-[10px] text-outline font-medium">
                                {tag.is_custom
                                  ? t("documents.tag_custom_badge")
                                  : t("members.tag_scope_system")}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Staged Files List */}
                    {stagedFiles.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-surface-container-high/60">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-on-surface">
                            {t("documents.staged_title", { count: stagedFiles.length })}
                          </span>
                          <button
                            type="button"
                            onClick={() => setStagedFiles([])}
                            className="text-[11px] text-error hover:underline"
                          >
                            {t("documents.clear_all_staged")}
                          </button>
                        </div>

                        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                          {stagedFiles.map((file, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-xl bg-surface-container-high/40 border border-outline-variant/20 flex items-center justify-between text-xs"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="material-symbols-outlined text-primary text-[18px]">
                                  attachment
                                </span>
                                <div className="min-w-0">
                                  <p className="font-semibold text-on-surface truncate">
                                    {file.name}
                                  </p>
                                  <p className="text-[10px] text-on-surface-variant">
                                    {formatBytes(file.size)}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeStagedFile(idx)}
                                className="p-1 text-outline hover:text-error rounded transition-colors"
                              >
                                <span className="material-symbols-outlined text-[16px]">close</span>
                              </button>
                            </div>
                          ))}
                        </div>

                        <button
                          type="button"
                          data-testid="ingest-start-batch-btn"
                          onClick={handleStartBatchUpload}
                          disabled={isUploadingBatch}
                          className="w-full py-3 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs transition-colors disabled:opacity-50"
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
                                {t("documents.btn_start_ingest_batch", {
                                  count: stagedFiles.length,
                                })}
                              </span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </Can>

                {/* Right Column: Live Ingestion Queue (Col 5) */}
                <div className="lg:col-span-5 bg-surface-container-lowest p-5 rounded-xl shadow-xs border border-outline-variant/30 space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-surface-container-high/60">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-primary text-[20px]">
                        format_list_bulleted
                      </span>
                      <h3 className="text-sm font-bold text-on-surface">
                        {t("documents.queue_title")}
                      </h3>
                    </div>
                    {jobs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setJobs([])}
                        className="text-[11px] text-on-surface-variant hover:text-on-surface hover:underline"
                      >
                        {t("documents.queue_clear")}
                      </button>
                    )}
                  </div>

                  {jobs.length === 0 ? (
                    <div className="p-8 text-center text-xs text-on-surface-variant flex flex-col items-center gap-2">
                      <span className="material-symbols-outlined text-3xl text-outline">
                        hourglass_empty
                      </span>
                      <p className="font-semibold text-on-surface">
                        {t("documents.queue_empty_title")}
                      </p>
                      <p className="text-[11px] text-on-surface-variant">
                        {t("documents.queue_empty_desc")}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-0.5">
                      {jobs.map((job) => (
                        <div
                          key={job.jobId}
                          data-testid="ingest-job-card"
                          data-job-status={job.status}
                          className="p-3.5 rounded-xl border border-outline-variant/30 bg-surface-container-high/30 flex flex-col gap-2.5 transition-all"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <h5
                                className="font-bold text-xs text-on-surface truncate"
                                title={job.filename}
                              >
                                {job.filename}
                              </h5>
                              <p className="text-[10px] text-on-surface-variant mt-0.5">
                                {t("documents.job_started_at", { time: job.startedAt })}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <JobStatusBadge status={job.status} stage={job.stage} />
                              {(job.status === "pending" || job.status === "running") && (
                                <Can I="document:create">
                                  <Tooltip
                                    title={t(
                                      "documents.tooltip_cancel_job",
                                      "Hủy tác vụ nạp này"
                                    )}
                                  >
                                    <button
                                      type="button"
                                      data-testid="ingest-cancel-job-btn"
                                      onClick={() => handleCancelJob(job.jobId, job.filename)}
                                      className="text-[11px] text-outline hover:text-error p-0.5 rounded transition-colors"
                                    >
                                      <span className="material-symbols-outlined text-[15px]">
                                        cancel
                                      </span>
                                    </button>
                                  </Tooltip>
                                </Can>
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
                                  : job.status === "cancelled"
                                  ? "normal"
                                  : "active"
                              }
                              strokeColor={
                                job.status === "failed"
                                  ? "rgb(var(--md-error))"
                                  : job.status === "done"
                                  ? "rgb(var(--md-secondary))"
                                  : "rgb(var(--md-primary))"
                              }
                              size="small"
                              showInfo={false}
                            />
                          </div>

                          {/* Status Message & Chunk Count */}
                          <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
                            <span className="truncate pr-2">
                              {job.message ||
                                (job.status === "done"
                                  ? t("documents.job_done_desc")
                                  : t("documents.job_processing", "Đang xử lý..."))}
                            </span>
                            {job.totalChunks ? (
                              <span className="shrink-0 font-medium text-[10px] bg-surface-container-high px-1.5 py-0.5 rounded text-on-surface-variant">
                                {job.chunksProcessed
                                  ? `${job.chunksProcessed}/${job.totalChunks}`
                                  : `${job.totalChunks}`}{" "}
                                {t("documents.chunks_unit", "chunks")}
                              </span>
                            ) : null}
                          </div>

                          {job.status === "failed" && job.error && (
                            <div className="p-2 rounded-lg bg-error-container/40 border border-error/25 text-error text-[11px]">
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
            <div className="w-full">
              <OpenProjectSyncCard
                projectId={activeProjectId || ""}
                readOnly={!canManageOpenProject}
              />
            </div>
          )}
        </div>
      </div>

      {/* Quick Upload Modal */}
      {isUploadModalOpen && (
        <Can I="document:create">
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="bg-surface-container-lowest rounded-xl p-6 shadow-2xl border border-outline-variant/30 w-full max-w-lg space-y-4">
              <div className="flex items-center justify-between border-b border-surface-container-high/60 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center shadow-xs">
                    <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                  </div>
                  <h3 className="font-bold text-base text-on-surface">
                    {modalTargetDoc
                      ? t("documents.modal_title_version", { name: modalTargetDoc.name })
                      : t("documents.modal_title_new")}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(false)}
                  className="p-1 rounded-lg text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>

              <form onSubmit={handleModalUploadSubmit} className="space-y-4">
                <div
                  onClick={() => document.getElementById("fileInputModalPrompt")?.click()}
                  className="border-2 border-dashed border-outline-variant/40 hover:border-primary rounded-xl p-6 text-center cursor-pointer bg-surface-container-high/30 hover:bg-surface-container-high/60 transition-colors space-y-2"
                >
                  <span className="material-symbols-outlined text-primary text-4xl">
                    upload_file
                  </span>
                  <p className="text-xs font-bold text-on-surface">
                    {modalFile ? modalFile.name : t("documents.modal_dropzone_prompt")}
                  </p>
                  <p className="text-[11px] text-on-surface-variant">
                    {t("documents.modal_dropzone_limit")}
                  </p>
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

                <div className="space-y-2">
                  <label className="text-xs font-bold text-on-surface">
                    {t("documents.access_tag_label")}
                  </label>
                  <select
                    value={modalTag}
                    onChange={(e) => setModalTag(e.target.value)}
                    className="w-full p-2.5 rounded-lg bg-surface-container-high border border-outline-variant/30 text-xs font-semibold text-on-surface focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer"
                  >
                    {accessTags.map((tag) => (
                      <option key={tag.id} value={tag.name}>
                        {tag.name}
                      </option>
                    ))}
                  </select>
                  {(() => {
                    const activeTagObj = accessTags.find((tag) => tag.name === modalTag);
                    if (!activeTagObj) return null;
                    return (
                      <div className="p-2 rounded-lg bg-surface-container-low border border-outline-variant/20 text-[11px] text-on-surface-variant leading-relaxed">
                        <span className="font-bold text-on-surface block text-[10px] uppercase mb-0.5">
                          {t("documents.access_tag_annotation")}
                        </span>
                        {activeTagObj.description}
                      </div>
                    );
                  })()}
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-surface-container-high/60">
                  <button
                    type="button"
                    onClick={() => setIsUploadModalOpen(false)}
                    className="px-4 py-2 rounded-lg text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high transition-colors"
                  >
                    {t("documents.modal_btn_cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={!modalFile || modalUploading}
                    className="px-4 py-2 rounded-lg text-xs font-bold bg-primary text-on-primary hover:bg-primary-container disabled:opacity-50 flex items-center gap-1.5 shadow-xs transition-colors"
                  >
                    {modalUploading && (
                      <span className="material-symbols-outlined text-[16px] animate-spin">
                        sync
                      </span>
                    )}
                    <span>
                      {modalUploading
                        ? t("documents.modal_btn_uploading")
                        : t("documents.modal_btn_submit")}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </Can>
      )}

      {/* Import from System Knowledge Repository Modal */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-xl border border-outline-variant/30 w-full max-w-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-surface-container-high pb-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]">library_add</span>
                </div>
                <div>
                  <h3 className="font-bold text-base text-on-surface">
                    {t("documents.import_modal_title")}
                  </h3>
                  <p className="text-xs text-on-surface-variant">
                    {t("documents.import_modal_desc")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="p-1 rounded-lg text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {/* Search filter for catalog */}
            <div className="relative shrink-0">
              <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[18px]">
                search
              </span>
              <input
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder={t("documents.import_search_placeholder")}
                className="w-full pl-9 pr-4 py-2 rounded-lg bg-surface-container-high border border-outline-variant/30 text-xs text-on-surface focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {/* Catalog Documents List */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1 min-h-[220px]">
              {loadingCatalog ? (
                <div className="py-12 text-center text-xs text-on-surface-variant flex flex-col items-center gap-2">
                  <span className="material-symbols-outlined text-2xl text-primary animate-spin">
                    sync
                  </span>
                  <span>{t("common.loading", "Đang tải dữ liệu...")}</span>
                </div>
              ) : (
                (() => {
                  const filtered = catalogDocs.filter((d) => {
                    const matchQuery =
                      d.title.toLowerCase().includes(catalogSearch.toLowerCase()) ||
                      d.project_name.toLowerCase().includes(catalogSearch.toLowerCase());
                    return matchQuery;
                  });

                  if (filtered.length === 0) {
                    return (
                      <div className="py-12 text-center text-xs text-on-surface-variant">
                        {t("documents.import_no_docs")}
                      </div>
                    );
                  }

                  return filtered.map((doc) => {
                    const isCurrent = doc.project_id === activeProjectId;
                    const isSelected = selectedCatalogIds.includes(doc.id);
                    return (
                      <div
                        key={doc.id}
                        onClick={() => {
                          if (isCurrent) return;
                          if (isSelected) {
                            setSelectedCatalogIds(
                              selectedCatalogIds.filter((id) => id !== doc.id)
                            );
                          } else {
                            setSelectedCatalogIds([...selectedCatalogIds, doc.id]);
                          }
                        }}
                        className={`p-3 rounded-xl border text-xs flex items-center justify-between transition-all ${
                          isCurrent
                            ? "bg-surface-container-high/20 border-outline-variant/20 opacity-50 cursor-not-allowed"
                            : isSelected
                            ? "bg-primary-fixed/20 border-primary cursor-pointer shadow-xs"
                            : "bg-surface-container-low border-outline-variant/30 hover:border-outline-variant cursor-pointer"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            disabled={isCurrent}
                            checked={isSelected}
                            onChange={() => {}}
                            className="rounded border-outline text-primary focus:ring-primary cursor-pointer"
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="font-bold text-on-surface truncate">
                              {doc.title}
                            </span>
                            <span className="text-[11px] text-on-surface-variant mt-0.5">
                              {t("documents.col_source_project")}:{" "}
                              <span className="font-semibold text-on-surface">
                                {doc.project_name}
                              </span>{" "}
                              · {doc.version_count}{" "}
                              {t("documents.history_v_label", "phiên bản")}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {doc.latest_access_tag && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${getTagColorClass(
                                doc.latest_access_tag
                              )}`}
                            >
                              {doc.latest_access_tag}
                            </span>
                          )}
                          {isCurrent && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-medium">
                              {t("members.user_already_member")}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  });
                })()
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-surface-container-high/60 shrink-0">
              <span className="text-xs text-on-surface-variant">
                {t("documents.selected_count", {
                  count: selectedCatalogIds.length,
                  defaultValue: `Đã chọn: ${selectedCatalogIds.length}`,
                })}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high transition-colors"
                >
                  {t("documents.modal_btn_cancel")}
                </button>
                <button
                  type="button"
                  onClick={handleImportSubmit}
                  disabled={selectedCatalogIds.length === 0 || isImporting}
                  className="px-4 py-2 rounded-lg text-xs font-bold bg-primary text-on-primary hover:bg-primary-container disabled:opacity-50 flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  {isImporting && (
                    <span className="material-symbols-outlined text-[16px] animate-spin">
                      sync
                    </span>
                  )}
                  <span>
                    {t("documents.import_btn_submit", { count: selectedCatalogIds.length })}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function DocumentsPage() {
  return (
    <AppShell>
      <PageAccessGuard requiredActions={["document:read", "document:create"]} match="any">
        <Suspense fallback={<DocumentsLoadingFallback />}>
          <DocumentsPageContent />
        </Suspense>
      </PageAccessGuard>
    </AppShell>
  );
}
