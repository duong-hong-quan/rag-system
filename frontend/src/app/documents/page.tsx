"use client";

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { Modal, message, Tooltip } from "antd";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { listProjectDocuments, getProjectStats } from "@/modules/projects/api/projectApi";
import { uploadDocument, getIngestStatus } from "@/modules/ingest/api/ingestApi";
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
  documentId?: string | null;
  error?: string | null;
  startedAt: string;
}

interface DocumentsPageProps {
  defaultTab?: "repository" | "upload" | "openproject";
}

export default function DocumentsPage({ defaultTab = "repository" }: DocumentsPageProps) {
  const { t } = useTranslation();
  const { activeProjectId, activeProject } = useProjects();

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
                ? "Bảo mật (Tier-2)"
                : tagType === "internal"
                ? "Nội bộ (Internal)"
                : "Công khai (Public)",
            tagType,
            size: "Đã index vector",
            author: "Hệ thống RAG",
            date: d.latest_uploaded_at
              ? new Date(d.latest_uploaded_at).toLocaleDateString("vi-VN")
              : "Hôm nay",
            rawDate: d.latest_uploaded_at,
            status: "ready",
            format,
            summary: `Tài liệu tri thức dự án với ${d.version_count} phiên bản được phân quyền nghiêm ngặt.`,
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
  }, [activeProjectId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadRealDocuments();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadRealDocuments]);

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
          if (job.status === "done" || job.status === "failed") return job;
          try {
            const statusRes = await getIngestStatus(job.jobId);
            if (statusRes.status === "done") {
              hasCompleted = true;
              message.success(`Tài liệu "${job.filename}" đã được lập chỉ mục vector thành công!`);
            } else if (statusRes.status === "failed") {
              message.error(`Xử lý "${job.filename}" thất bại: ${statusRes.error || "Lỗi không xác định"}`);
            }
            return {
              ...job,
              status: statusRes.status,
              documentId: statusRes.document_id,
              error: statusRes.error,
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
  }, [jobs, loadRealDocuments]);

  // Open file in browser or download
  const handleOpenFile = async (disposition: "inline" | "attachment") => {
    if (!selectedDoc) return;
    try {
      const latestVersion = docVersions[0];
      if (!latestVersion) {
        message.warning("Chưa có phiên bản khả dụng để xem/tải.");
        return;
      }
      const urlInfo = await getVersionUrl(selectedDoc.id, latestVersion.id, disposition);
      if (urlInfo?.url) {
        window.open(urlInfo.url, "_blank");
      }
    } catch (err: any) {
      message.error(`Không thể lấy đường dẫn tệp: ${err.message}`);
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
      message.error(`Không thể lấy tệp phiên bản: ${err.message}`);
    }
  };

  // Delete entire document
  const handleDeleteDocument = (docId: string, docName: string) => {
    Modal.confirm({
      title: "Xóa tài liệu vĩnh viễn?",
      content: `Bạn có chắc muốn xóa tài liệu "${docName}" và toàn bộ các phiên bản, phân đoạn vector liên quan?`,
      okText: "Xác nhận xóa",
      okType: "danger",
      cancelText: "Hủy",
      async onOk() {
        try {
          await deleteDocument(docId);
          message.success(`Đã xóa tài liệu "${docName}" thành công.`);
          await loadRealDocuments();
        } catch (err: any) {
          message.error(`Lỗi khi xóa tài liệu: ${err.message}`);
        }
      },
    });
  };

  // Delete specific version
  const handleDeleteVersion = (docId: string, versionId: string, verNum: number) => {
    Modal.confirm({
      title: "Xóa phiên bản?",
      content: `Bạn có chắc muốn xóa phiên bản v${verNum} này không?`,
      okText: "Xóa",
      okType: "danger",
      cancelText: "Hủy",
      async onOk() {
        try {
          await deleteDocumentVersion(docId, versionId);
          message.success(`Đã xóa phiên bản v${verNum}.`);
          await loadRealDocuments();
          if (selectedDoc) {
            const updated = await listVersions(docId);
            setDocVersions(updated);
          }
        } catch (err: any) {
          message.error(`Lỗi khi xóa phiên bản: ${err.message}`);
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
      message.warning("Vui lòng chọn dự án trước khi nạp tài liệu.");
      return;
    }
    if (stagedFiles.length === 0) {
      message.warning("Vui lòng chọn ít nhất một tệp để nạp.");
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
              status: "pending",
              startedAt: new Date().toLocaleTimeString("vi-VN"),
            },
            ...prev,
          ]);
        } catch (err: any) {
          message.error(`Lỗi nạp tệp "${file.name}": ${err.message}`);
        }
      }
      message.success(`Đã đưa ${stagedFiles.length} tệp vào hàng đợi phân tích & lập chỉ mục RAG!`);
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
          status: "pending",
          startedAt: new Date().toLocaleTimeString("vi-VN"),
        },
        ...prev,
      ]);

      message.success(`Đã nạp file "${fileName}". Hệ thống đang xử lý trong nền!`);
      // Automatically switch to upload tab so user can see live progress
      setActiveTab("upload");
    } catch (err: any) {
      message.error(`Lỗi nạp tài liệu: ${err.message}`);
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
        return { icon: "picture_as_pdf", bg: "bg-rose-50 text-rose-600 border-rose-200" };
      case "docx":
        return { icon: "article", bg: "bg-blue-50 text-blue-600 border-blue-200" };
      case "xlsx":
        return { icon: "table_chart", bg: "bg-emerald-50 text-emerald-600 border-emerald-200" };
      case "md":
        return { icon: "description", bg: "bg-purple-50 text-purple-600 border-purple-200" };
      case "txt":
        return { icon: "text_snippet", bg: "bg-slate-50 text-slate-600 border-slate-200" };
      default:
        return { icon: "draft", bg: "bg-amber-50 text-amber-600 border-amber-200" };
    }
  };

  return (
    <AppShell>
      <div className="w-full p-3 sm:p-5 lg:p-7 space-y-6 max-w-7xl mx-auto">
        {/* Top Header & Dynamic Breadcrumb */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-outline-variant/30">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-on-surface-variant font-medium">
              <span className="hover:text-primary transition-colors cursor-pointer">
                {t("documents.breadcrumb_home", "Trang chủ")}
              </span>
              <span>/</span>
              <span className="hover:text-primary transition-colors cursor-pointer">
                {activeProject?.name || activeProjectId || "Dự án"}
              </span>
              <span>/</span>
              <span className="text-primary font-semibold">
                Quản lý & Nạp tri thức (Ingest)
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-on-surface flex items-center gap-2.5">
              <span>Cơ sở Tri thức & Nạp Dữ liệu</span>
              {activeProject && (
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-semibold">
                  {activeProject.name}
                </span>
              )}
            </h1>
            <p className="text-xs sm:text-sm text-on-surface-variant">
              Tải lên tài liệu nghiệp vụ, phân tách chunks thông minh và lập chỉ mục Vector HNSW phục vụ Trợ lý AI.
            </p>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex items-center flex-wrap gap-2.5">
            <button
              onClick={() => setActiveTab("openproject")}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-all shadow-xs ${
                activeTab === "openproject"
                  ? "bg-primary text-white border-primary"
                  : "bg-surface-container-lowest text-on-surface border-outline-variant/40 hover:bg-surface-container-low"
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">sync_alt</span>
              <span>Đồng bộ OpenProject</span>
              {opConfig?.is_active && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              )}
            </button>

            <button
              onClick={() => loadRealDocuments()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-container-lowest text-on-surface border border-outline-variant/40 hover:bg-surface-container-low text-xs sm:text-sm font-semibold shadow-xs transition-all"
              title="Làm mới toàn bộ danh sách & chỉ mục"
            >
              <span className={`material-symbols-outlined text-[18px] ${loading ? "animate-spin text-primary" : ""}`}>
                sync
              </span>
              <span className="hidden sm:inline">Làm mới</span>
            </button>

            <button
              onClick={() => {
                setModalTargetDoc(null);
                setModalFile(null);
                setIsUploadModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:opacity-90 text-white text-xs sm:text-sm font-semibold shadow-sm transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
              <span>+ Nạp tài liệu nhanh</span>
            </button>
          </div>
        </div>

        {/* Dynamic Metrics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-surface-container-lowest p-4 rounded-2xl shadow-xs border border-outline-variant/40 flex flex-col justify-between">
            <div className="flex items-center justify-between text-on-surface-variant text-xs font-semibold">
              <span>Tổng tài liệu</span>
              <span className="material-symbols-outlined text-primary text-[20px]">folder_open</span>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-on-surface">{docs.length}</span>
              <span className="text-emerald-600 font-code-sm text-xs font-semibold flex items-center gap-1 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                <span className="material-symbols-outlined text-[13px]">verified</span>
                Đã đồng bộ
              </span>
            </div>
          </div>

          <div className="bg-surface-container-lowest p-4 rounded-2xl shadow-xs border border-outline-variant/40 flex flex-col justify-between">
            <div className="flex items-center justify-between text-on-surface-variant text-xs font-semibold">
              <span>Vector Chunks (HNSW)</span>
              <span className="material-symbols-outlined text-blue-600 text-[20px]">hub</span>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-blue-600">
                {totalChunks !== null ? totalChunks.toLocaleString("vi-VN") : "0"}
              </span>
              <span className="text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-blue-200">
                768-dim SBERT
              </span>
            </div>
          </div>

          <div className="bg-surface-container-lowest p-4 rounded-2xl shadow-xs border border-outline-variant/40 flex flex-col justify-between">
            <div className="flex items-center justify-between text-on-surface-variant text-xs font-semibold">
              <span>Phân quyền bảo mật</span>
              <span className="material-symbols-outlined text-amber-600 text-[20px]">lock</span>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-on-surface">{uniqueAccessTags} Nhóm</span>
              <span className="px-2 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-full font-code-sm text-[11px] font-semibold">
                RBAC Active
              </span>
            </div>
          </div>

          <div className="bg-surface-container-lowest p-4 rounded-2xl shadow-xs border border-outline-variant/40 flex flex-col justify-between">
            <div className="flex items-center justify-between text-on-surface-variant text-xs font-semibold">
              <span>Lưu trữ & Pipeline</span>
              <span className="material-symbols-outlined text-purple-600 text-[20px]">cloud_done</span>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-purple-600">MinIO S3</span>
              <span className="text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-purple-200">
                Auto Chunking
              </span>
            </div>
          </div>
        </div>

        {/* 3 Main Segmented Tabs */}
        <div className="flex items-center p-1 bg-surface-container-low rounded-2xl border border-outline-variant/30 gap-1 w-full max-w-xl">
          <button
            onClick={() => setActiveTab("repository")}
            className={`flex-1 py-2 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              activeTab === "repository"
                ? "bg-surface-container-lowest text-primary shadow-xs border border-outline-variant/40"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">folder_data</span>
            <span>Kho tài liệu</span>
            <span className="px-1.5 py-0.2 rounded-full text-[11px] font-bold bg-primary/10 text-primary">
              {docs.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab("upload")}
            className={`flex-1 py-2 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              activeTab === "upload"
                ? "bg-surface-container-lowest text-primary shadow-xs border border-outline-variant/40"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">rocket_launch</span>
            <span>Nạp tài liệu & Pipeline</span>
            {jobs.some((j) => j.status === "pending" || j.status === "running") && (
              <span className="w-2 h-2 rounded-full bg-blue-500 animate-ping"></span>
            )}
          </button>

          <button
            onClick={() => setActiveTab("openproject")}
            className={`flex-1 py-2 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              activeTab === "openproject"
                ? "bg-surface-container-lowest text-primary shadow-xs border border-outline-variant/40"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">sync_alt</span>
            <span>OpenProject</span>
          </button>
        </div>

        {/* TAB 1: KHO TÀI LIỆU & CHỈ MỤC */}
        {activeTab === "repository" && (
          <div className="space-y-4">
            {/* Filter & Search Bar */}
            <div className="bg-surface-container-lowest p-3.5 sm:p-4 rounded-2xl shadow-xs border border-outline-variant/40">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 flex-1">
                  {/* Search box */}
                  <div className="relative min-w-[240px] flex-1">
                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">
                      search
                    </span>
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-8 py-2 rounded-xl bg-surface-container-low text-xs sm:text-sm text-on-surface placeholder:text-on-surface-variant/70 focus:outline-none focus:bg-surface-container-lowest focus:ring-1 focus:ring-primary border border-outline-variant/30"
                      placeholder="Tìm kiếm theo tên tài liệu, phiên bản..."
                      type="text"
                    />
                    {searchQuery && (
                      <button
                        onClick={() => setSearchQuery("")}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface"
                      >
                        <span className="material-symbols-outlined text-[16px]">close</span>
                      </button>
                    )}
                  </div>

                  {/* Filter Access Tag */}
                  <div className="flex items-center gap-1.5 bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs">
                    <span className="text-on-surface-variant font-medium">Quyền xem:</span>
                    <select
                      value={filterTag}
                      onChange={(e) => setFilterTag(e.target.value)}
                      className="bg-transparent text-on-surface font-semibold focus:outline-none cursor-pointer"
                    >
                      <option value="all">Tất cả quyền</option>
                      <option value="internal">Toàn bộ nhân viên (Internal)</option>
                      <option value="confidential">Bảo mật (Confidential)</option>
                      <option value="public">Công khai (Public)</option>
                    </select>
                  </div>

                  {/* Filter Format */}
                  <div className="flex items-center gap-1.5 bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 text-xs">
                    <span className="text-on-surface-variant font-medium">Định dạng:</span>
                    <select
                      value={filterFormat}
                      onChange={(e) => setFilterFormat(e.target.value)}
                      className="bg-transparent text-on-surface font-semibold focus:outline-none cursor-pointer"
                    >
                      <option value="all">Tất cả định dạng</option>
                      <option value="pdf">Tệp PDF (.pdf)</option>
                      <option value="docx">Word (.docx)</option>
                      <option value="xlsx">Excel (.xlsx, .xls)</option>
                      <option value="md">Markdown (.md)</option>
                      <option value="txt">Văn bản (.txt)</option>
                    </select>
                  </div>
                </div>

                {/* View Mode Toggle (Table / Grid) & Count */}
                <div className="flex items-center justify-between lg:justify-end gap-3 pt-2 lg:pt-0 border-t lg:border-t-0 border-outline-variant/20">
                  <span className="text-xs text-on-surface-variant font-medium">
                    {filteredDocs.length} / {docs.length} tài liệu
                  </span>

                  <div className="flex items-center p-0.5 bg-surface-container-low rounded-lg border border-outline-variant/30">
                    <button
                      onClick={() => setViewMode("table")}
                      className={`p-1.5 rounded-md transition-colors ${
                        viewMode === "table"
                          ? "bg-surface-container-lowest text-primary shadow-xs"
                          : "text-on-surface-variant hover:text-on-surface"
                      }`}
                      title="Xem danh sách bảng"
                    >
                      <span className="material-symbols-outlined text-[18px]">table_rows</span>
                    </button>
                    <button
                      onClick={() => setViewMode("grid")}
                      className={`p-1.5 rounded-md transition-colors ${
                        viewMode === "grid"
                          ? "bg-surface-container-lowest text-primary shadow-xs"
                          : "text-on-surface-variant hover:text-on-surface"
                      }`}
                      title="Xem dạng lưới thẻ"
                    >
                      <span className="material-symbols-outlined text-[18px]">grid_view</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Empty State */}
            {docs.length === 0 && !loading ? (
              <div className="bg-surface-container-lowest rounded-2xl p-12 text-center border border-outline-variant/40 flex flex-col items-center justify-center gap-4">
                <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-3xl">upload_file</span>
                </div>
                <div className="max-w-md">
                  <h3 className="text-lg font-bold text-on-surface">Chưa có tài liệu nào trong dự án</h3>
                  <p className="text-xs text-on-surface-variant mt-1.5 leading-relaxed">
                    Nạp tệp tài liệu đầu tiên (PDF, DOCX, XLSX, Markdown) để hệ thống RAG tự động phân tích chunks, tạo embeddings và lập chỉ mục tìm kiếm thông minh.
                  </p>
                </div>
                <button
                  onClick={() => setActiveTab("upload")}
                  className="px-5 py-2.5 rounded-xl bg-primary hover:opacity-90 text-white font-semibold text-xs flex items-center gap-2 shadow-xs transition-all"
                >
                  <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                  <span>Chuyển sang Studio Nạp tài liệu</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Main Documents Content (Col 8) */}
                <div className="lg:col-span-8 flex flex-col bg-surface-container-lowest rounded-2xl shadow-xs border border-outline-variant/40 overflow-hidden">
                  {/* Table View */}
                  {viewMode === "table" ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-surface-container-low text-xs text-on-surface border-b border-outline-variant/30">
                            <th className="py-3 px-3.5 font-semibold">Tên tài liệu</th>
                            <th className="py-3 px-3 font-semibold">Phân quyền</th>
                            <th className="py-3 px-3 font-semibold">Phiên bản</th>
                            <th className="py-3 px-3 font-semibold">Ngày nạp</th>
                            <th className="py-3 px-3 font-semibold">Trạng thái AI</th>
                            <th className="py-3 px-3.5 text-right font-semibold">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="text-xs divide-y divide-outline-variant/20 text-on-surface">
                          {filteredDocs.map((item) => {
                            const isSelected = selectedDoc?.id === item.id;
                            const badge = getFileBadgeIcon(item.format);
                            return (
                              <tr
                                key={item.id}
                                onClick={() => setSelectedDoc(item)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected
                                    ? "bg-primary/10 hover:bg-primary/15"
                                    : "hover:bg-surface-container-low/70"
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
                                    className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                                      item.tagType === "confidential"
                                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                                        : item.tagType === "public"
                                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                        : "bg-blue-50 text-blue-700 border border-blue-200"
                                    }`}
                                  >
                                    {item.tagType === "confidential" && (
                                      <span className="material-symbols-outlined text-[13px]">lock</span>
                                    )}
                                    {item.tag}
                                  </span>
                                </td>

                                <td className="py-3.5 px-3 font-code-sm font-semibold">
                                  v{item.latestVersionNumber}{" "}
                                  <span className="text-on-surface-variant font-normal font-sans">
                                    ({item.versionCount} bản)
                                  </span>
                                </td>

                                <td className="py-3.5 px-3 text-on-surface-variant font-medium">
                                  {item.date}
                                </td>

                                <td className="py-3.5 px-3">
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                    <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                    Đã index
                                  </span>
                                </td>

                                <td className="py-3.5 px-3.5 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    <Tooltip title="Xem tệp gốc trong tab mới">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedDoc(item);
                                          handleOpenFile("inline");
                                        }}
                                        className="p-1.5 rounded-lg hover:bg-surface-container-high text-primary transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[18px]">visibility</span>
                                      </button>
                                    </Tooltip>

                                    <Tooltip title="Tải phiên bản mới cho tệp này">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedDoc(item);
                                          setTargetDocId(item.id);
                                          setActiveTab("upload");
                                        }}
                                        className="p-1.5 rounded-lg hover:bg-surface-container-high text-blue-600 transition-colors"
                                      >
                                        <span className="material-symbols-outlined text-[18px]">upgrade</span>
                                      </button>
                                    </Tooltip>

                                    <Tooltip title="Xóa tài liệu">
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteDocument(item.id, item.name);
                                        }}
                                        className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 transition-colors"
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
                                ? "bg-primary/5 border-primary/40 shadow-xs"
                                : "bg-surface-container-lowest border-outline-variant/30 hover:border-primary/30 hover:bg-surface-container-low"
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
                                  <h4 className="font-semibold text-xs text-on-surface truncate">
                                    {item.name}
                                  </h4>
                                  <p className="text-[11px] text-on-surface-variant">
                                    v{item.latestVersionNumber} ({item.versionCount} bản) · {item.date}
                                  </p>
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold shrink-0 ${
                                  item.tagType === "confidential"
                                    ? "bg-rose-50 text-rose-700 border border-rose-200"
                                    : item.tagType === "public"
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                    : "bg-blue-50 text-blue-700 border border-blue-200"
                                }`}
                              >
                                {item.tag}
                              </span>
                            </div>

                            <div className="flex items-center justify-between pt-2 border-t border-outline-variant/20 text-xs">
                              <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold text-[11px]">
                                <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                Sẵn sàng
                              </span>

                              <div className="flex items-center gap-1">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedDoc(item);
                                    handleOpenFile("inline");
                                  }}
                                  className="p-1 text-on-surface-variant hover:text-primary"
                                  title="Xem tệp gốc"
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
                                  className="p-1 text-on-surface-variant hover:text-blue-600"
                                  title="Nạp phiên bản mới"
                                >
                                  <span className="material-symbols-outlined text-[18px]">upgrade</span>
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteDocument(item.id, item.name);
                                  }}
                                  className="p-1 text-on-surface-variant hover:text-rose-600"
                                  title="Xóa"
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
                  <div className="p-3.5 bg-surface-container-low/50 flex items-center justify-between border-t border-outline-variant/30 text-xs text-on-surface-variant">
                    <span>
                      Đang hiển thị {filteredDocs.length} trong tổng số {docs.length} tài liệu của dự án
                    </span>
                    <span className="font-semibold text-primary">100% Vector Indexed</span>
                  </div>
                </div>

                {/* Document Details & Version History Inspector (Col 4) */}
                <div className="lg:col-span-4 flex flex-col gap-4">
                  {selectedDoc ? (
                    <div className="bg-surface-container-lowest rounded-2xl shadow-xs border border-outline-variant/40 p-4 sm:p-5 flex flex-col gap-4">
                      {/* Title & Badge */}
                      <div className="flex items-center justify-between pb-3 border-b border-outline-variant/30">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-primary text-[20px]">
                            description
                          </span>
                          <span className="text-sm font-bold text-on-surface">
                            Chi tiết tài liệu
                          </span>
                        </div>
                        <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                          HNSW Active
                        </span>
                      </div>

                      {/* Header file info */}
                      <div className="p-3 rounded-xl bg-surface-container-low flex items-center gap-3">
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
                          <h4 className="font-bold text-xs text-on-surface truncate">
                            {selectedDoc.name}
                          </h4>
                          <p className="text-[11px] text-on-surface-variant mt-0.5">
                            Phiên bản mới nhất: v{selectedDoc.latestVersionNumber} · {selectedDoc.date}
                          </p>
                        </div>
                      </div>

                      {/* Metadata Grid */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 rounded-xl bg-surface-container-low flex flex-col gap-0.5">
                          <span className="text-[10px] uppercase font-semibold text-on-surface-variant">
                            Quyền xem
                          </span>
                          <span className="font-semibold text-primary truncate">{selectedDoc.tag}</span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-surface-container-low flex flex-col gap-0.5">
                          <span className="text-[10px] uppercase font-semibold text-on-surface-variant">
                            Tổng phiên bản
                          </span>
                          <span className="font-semibold text-on-surface">
                            {selectedDoc.versionCount} bản lưu vết
                          </span>
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleOpenFile("inline")}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-primary text-white text-xs font-semibold hover:opacity-90 transition-all shadow-xs"
                        >
                          <span className="material-symbols-outlined text-[16px]">visibility</span>
                          <span>Xem tệp gốc</span>
                        </button>
                        <button
                          onClick={() => handleOpenFile("attachment")}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-surface-container-low hover:bg-surface-container-high text-on-surface text-xs font-semibold border border-outline-variant/30 transition-all"
                        >
                          <span className="material-symbols-outlined text-[16px]">download</span>
                          <span>Tải về</span>
                        </button>
                      </div>

                      {/* Version History List */}
                      <div className="space-y-2 pt-2 border-t border-outline-variant/30">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-on-surface flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-primary text-[16px]">
                              history
                            </span>
                            Lịch sử các phiên bản:
                          </span>
                          <button
                            onClick={() => {
                              setTargetDocId(selectedDoc.id);
                              setActiveTab("upload");
                            }}
                            className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-0.5"
                          >
                            <span className="material-symbols-outlined text-[13px]">add</span>
                            + Nạp bản mới
                          </button>
                        </div>

                        {docVersions.length > 0 ? (
                          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                            {docVersions.map((v) => (
                              <div
                                key={v.id}
                                className="p-2.5 rounded-xl bg-surface-container-low text-xs flex items-center justify-between group hover:bg-surface-container-high transition-colors"
                              >
                                <div className="flex flex-col min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-code-sm font-bold text-on-surface">
                                      v{v.version_number}
                                    </span>
                                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-primary/10 text-primary font-medium">
                                      {v.access_tag}
                                    </span>
                                  </div>
                                  <span className="text-[11px] text-on-surface-variant mt-0.5">
                                    {formatBytes(v.size_bytes)} · {new Date(v.created_at).toLocaleDateString("vi-VN")}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1">
                                  <Tooltip title="Xem tệp phiên bản này">
                                    <button
                                      onClick={() => handleOpenVersionFile(v.id, "inline")}
                                      className="p-1 rounded text-on-surface-variant hover:text-primary"
                                    >
                                      <span className="material-symbols-outlined text-[16px]">
                                        visibility
                                      </span>
                                    </button>
                                  </Tooltip>
                                  <Tooltip title="Tải phiên bản này">
                                    <button
                                      onClick={() => handleOpenVersionFile(v.id, "attachment")}
                                      className="p-1 rounded text-on-surface-variant hover:text-primary"
                                    >
                                      <span className="material-symbols-outlined text-[16px]">
                                        download
                                      </span>
                                    </button>
                                  </Tooltip>
                                  <Tooltip title="Xóa phiên bản này">
                                    <button
                                      onClick={() =>
                                        handleDeleteVersion(selectedDoc.id, v.id, v.version_number)
                                      }
                                      className="opacity-0 group-hover:opacity-100 p-1 rounded text-rose-500 hover:bg-rose-50 transition-all"
                                    >
                                      <span className="material-symbols-outlined text-[16px]">
                                        delete
                                      </span>
                                    </button>
                                  </Tooltip>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-on-surface-variant italic py-2">
                            Đang tải lịch sử phiên bản...
                          </p>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="bg-surface-container-lowest rounded-2xl shadow-xs border border-outline-variant/40 p-8 text-center text-xs text-on-surface-variant">
                      <span className="material-symbols-outlined text-3xl text-outline-variant mb-2">
                        touch_app
                      </span>
                      <p>Chọn một tài liệu trong danh sách để xem chi tiết phiên bản và tải xuống.</p>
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
            <div className="bg-surface-container-lowest p-5 rounded-2xl shadow-xs border border-outline-variant/40">
              <div className="flex items-center justify-between pb-3 border-b border-outline-variant/30 mb-4">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[20px]">
                    account_tree
                  </span>
                  <span className="text-sm font-bold text-on-surface">
                    Quy trình Xử lý & Lập Chỉ mục RAG (Enterprise Pipeline)
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-emerald-600 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  Pipeline Trực tuyến
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-xs shrink-0">
                    1
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-on-surface">Lưu trữ Đối tượng</h5>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
                      Tải lên MinIO S3 an toàn, tạo định danh và lưu vết phiên bản.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold text-xs shrink-0">
                    2
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-on-surface">Trích xuất Văn bản</h5>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
                      Bóc tách text & tables từ PDF, DOCX, XLSX, TXT, Markdown.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs shrink-0">
                    3
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-on-surface">Phân đoạn Chunking</h5>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
                      Cắt đoạn ngữ nghĩa 500 tokens với overlap 50 tokens bảo toàn ngữ cảnh.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs shrink-0">
                    4
                  </div>
                  <div>
                    <h5 className="font-bold text-xs text-on-surface">Vector & HNSW Index</h5>
                    <p className="text-[11px] text-on-surface-variant mt-0.5">
                      Sinh embeddings 768 chiều & cập nhật chỉ mục pgvector, BM25.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Ingestion Studio: Upload Form + Staging Queue */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Column: Dropzone & Settings (Col 7) */}
              <div className="lg:col-span-7 space-y-4 bg-surface-container-lowest p-5 rounded-2xl shadow-xs border border-outline-variant/40">
                <div className="flex items-center justify-between pb-2 border-b border-outline-variant/30">
                  <h3 className="text-sm font-bold text-on-surface flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">
                      upload_file
                    </span>
                    Tải lên tệp tài liệu mới
                  </h3>
                  <span className="text-xs text-on-surface-variant">Tối đa 50MB / tệp</span>
                </div>

                {/* Target document selection (New vs Version upgrade) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-on-surface">Mục tiêu nạp tài liệu:</label>
                  <select
                    value={targetDocId}
                    onChange={(e) => setTargetDocId(e.target.value)}
                    className="w-full p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30 text-xs font-semibold text-on-surface focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <option value="__new__">✨ Tạo tài liệu hoàn toàn mới (New Document)</option>
                    {docs.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        🔄 Tạo phiên bản tiếp theo cho: &quot;{doc.name}&quot; (v{doc.latestVersionNumber + 1})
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
                      : "border-outline-variant/60 hover:border-primary bg-surface-container-low/50 hover:bg-surface-container-low"
                  }`}
                >
                  <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shadow-2xs">
                    <span className="material-symbols-outlined text-3xl">cloud_upload</span>
                  </div>
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-on-surface">
                      Kéo thả một hoặc nhiều tệp vào đây, hoặc nhấn để duyệt tệp
                    </p>
                    <p className="text-[11px] text-on-surface-variant mt-1">
                      Hỗ trợ: PDF (.pdf), Word (.docx), Excel (.xlsx, .xls), Markdown (.md), Text (.txt), JSON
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
                  <label className="text-xs font-bold text-on-surface">
                    Phân quyền truy cập (Access Security Tag):
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setUploadTag("internal")}
                      className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                        uploadTag === "internal"
                          ? "bg-blue-50/70 border-blue-500 shadow-xs"
                          : "bg-surface-container-low border-outline-variant/30 hover:border-outline-variant"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-xs text-blue-700">
                        <span className="material-symbols-outlined text-[16px]">apartment</span>
                        <span>INTERNAL</span>
                      </div>
                      <p className="text-[11px] text-on-surface-variant">
                        Toàn bộ nhân viên thuộc dự án có thể tra cứu.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setUploadTag("confidential")}
                      className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                        uploadTag === "confidential"
                          ? "bg-rose-50/70 border-rose-500 shadow-xs"
                          : "bg-surface-container-low border-outline-variant/30 hover:border-outline-variant"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-xs text-rose-700">
                        <span className="material-symbols-outlined text-[16px]">lock</span>
                        <span>CONFIDENTIAL</span>
                      </div>
                      <p className="text-[11px] text-on-surface-variant">
                        Bảo mật cao. Chỉ tài khoản có thẻ bảo mật mới xem được.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setUploadTag("public")}
                      className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                        uploadTag === "public"
                          ? "bg-emerald-50/70 border-emerald-500 shadow-xs"
                          : "bg-surface-container-low border-outline-variant/30 hover:border-outline-variant"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-xs text-emerald-700">
                        <span className="material-symbols-outlined text-[16px]">public</span>
                        <span>PUBLIC</span>
                      </div>
                      <p className="text-[11px] text-on-surface-variant">
                        Công khai cho toàn bộ khách hàng và đối tác.
                      </p>
                    </button>
                  </div>
                </div>

                {/* Staged Files List */}
                {stagedFiles.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-outline-variant/30">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-on-surface">
                        Danh sách tệp chờ nạp ({stagedFiles.length}):
                      </span>
                      <button
                        onClick={() => setStagedFiles([])}
                        className="text-[11px] text-rose-600 hover:underline"
                      >
                        Xóa tất cả
                      </button>
                    </div>

                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {stagedFiles.map((file, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-xl bg-surface-container-low flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="material-symbols-outlined text-primary text-[18px]">
                              attachment
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-on-surface truncate">{file.name}</p>
                              <p className="text-[10px] text-on-surface-variant">
                                {formatBytes(file.size)}
                              </p>
                            </div>
                          </div>
                          <button
                            onClick={() => removeStagedFile(idx)}
                            className="p-1 text-on-surface-variant hover:text-rose-600 rounded"
                          >
                            <span className="material-symbols-outlined text-[16px]">close</span>
                          </button>
                        </div>
                      ))}
                    </div>

                    <button
                      onClick={handleStartBatchUpload}
                      disabled={isUploadingBatch}
                      className="w-full py-3 rounded-xl bg-primary hover:opacity-90 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs transition-all disabled:opacity-50"
                    >
                      {isUploadingBatch ? (
                        <>
                          <span className="material-symbols-outlined text-[18px] animate-spin">
                            sync
                          </span>
                          <span>Đang gửi tệp vào tiến trình RAG...</span>
                        </>
                      ) : (
                        <>
                          <span className="material-symbols-outlined text-[18px]">
                            rocket_launch
                          </span>
                          <span>
                            Bắt đầu nạp {stagedFiles.length} tệp vào Pipeline RAG
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Right Column: Live Ingestion Queue (Col 5) */}
              <div className="lg:col-span-5 bg-surface-container-lowest p-5 rounded-2xl shadow-xs border border-outline-variant/40 space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-outline-variant/30">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[20px]">
                      format_list_bulleted
                    </span>
                    <h3 className="text-sm font-bold text-on-surface">
                      Tiến trình nạp (Ingestion Queue)
                    </h3>
                  </div>
                  {jobs.length > 0 && (
                    <button
                      onClick={() => setJobs([])}
                      className="text-[11px] text-on-surface-variant hover:underline"
                    >
                      Dọn dẹp
                    </button>
                  )}
                </div>

                {jobs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-on-surface-variant flex flex-col items-center gap-2">
                    <span className="material-symbols-outlined text-3xl text-outline-variant">
                      hourglass_empty
                    </span>
                    <p>Chưa có tiến trình nạp nào gần đây.</p>
                    <p className="text-[11px] text-outline">
                      Các tệp sau khi tải lên sẽ hiển thị tiến độ phân tích, chunking và embedding tại đây.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-0.5">
                    {jobs.map((job) => (
                      <div
                        key={job.jobId}
                        className="p-3.5 rounded-xl border border-outline-variant/30 bg-surface-container-low flex flex-col gap-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h5 className="font-bold text-xs text-on-surface truncate">
                              {job.filename}
                            </h5>
                            <p className="text-[10px] text-on-surface-variant mt-0.5">
                              Khởi tạo lúc: {job.startedAt}
                            </p>
                          </div>
                          <JobStatusBadge status={job.status} />
                        </div>

                        {job.status === "failed" && job.error && (
                          <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px]">
                            Lỗi: {job.error}
                          </div>
                        )}

                        {job.status === "done" && (
                          <div className="text-[11px] text-emerald-700 flex items-center gap-1 font-semibold">
                            <span className="material-symbols-outlined text-[14px]">check_circle</span>
                            Hoàn tất trích xuất chunks & embeddings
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-2xl border border-outline-variant/40 w-full max-w-lg space-y-4">
            <div className="flex items-center justify-between border-b border-outline-variant/30 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-primary text-white flex items-center justify-center shadow-xs">
                  <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                </div>
                <h3 className="font-bold text-base text-on-surface">
                  {modalTargetDoc
                    ? `Nạp phiên bản mới cho "${modalTargetDoc.name}"`
                    : "Nạp tài liệu mới vào cơ sở tri thức"}
                </h3>
              </div>
              <button
                onClick={() => setIsUploadModalOpen(false)}
                className="p-1 rounded-lg text-on-surface-variant hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <form onSubmit={handleModalUploadSubmit} className="space-y-4">
              <div
                onClick={() => document.getElementById("fileInputModalPrompt")?.click()}
                className="border-2 border-dashed border-outline-variant/60 hover:border-primary rounded-xl p-6 text-center cursor-pointer bg-surface-container-low transition-colors space-y-2"
              >
                <span className="material-symbols-outlined text-primary text-4xl">upload_file</span>
                <p className="text-xs font-bold text-on-surface">
                  {modalFile ? modalFile.name : "Nhấp hoặc kéo thả tệp PDF, DOCX, XLSX, MD vào đây"}
                </p>
                <p className="text-[11px] text-on-surface-variant">Tối đa 50MB</p>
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
                <label className="text-xs font-bold text-on-surface">Phân quyền truy cập:</label>
                <select
                  value={modalTag}
                  onChange={(e) => setModalTag(e.target.value as AccessTag)}
                  className="w-full p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30 text-xs font-semibold focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer"
                >
                  <option value="internal">Toàn bộ nhân viên nội bộ (Internal)</option>
                  <option value="confidential">Tài liệu bảo mật (Confidential / Tier-2)</option>
                  <option value="public">Công khai cho khách hàng (Public)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-outline-variant/30">
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={!modalFile || modalUploading}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-primary text-white hover:opacity-90 disabled:opacity-50 flex items-center gap-1.5 shadow-xs transition-all"
                >
                  {modalUploading && (
                    <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
                  )}
                  <span>{modalUploading ? "Đang gửi tệp..." : "Bắt đầu nạp tài liệu"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
