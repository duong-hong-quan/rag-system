"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import { Modal, message } from "antd";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { listProjectDocuments } from "@/modules/projects/api/projectApi";
import { uploadDocument, getIngestStatus } from "@/modules/ingest/api/ingestApi";
import { listVersions, getVersionUrl, deleteDocument, deleteDocumentVersion } from "@/modules/projects/api/documentApi";
import { useOpenProjectSync } from "@/modules/openproject/hooks/useOpenProjectSync";
import type { DocumentSummary, DocumentVersion, AccessTag } from "@/modules/shared/types/api";

interface DocItem {
  id: string;
  name: string;
  category: string;
  tag: string;
  tagType: "confidential" | "internal" | "public" | "tier1";
  size: string;
  author: string;
  date: string;
  status: "ready" | "indexing" | "error";
  format: "pdf" | "docx" | "md" | "json";
  summary: string;
  versionCount: number;
  latestVersionNumber: number;
}

export default function DocumentsPage() {
  const { t } = useTranslation();
  const { activeProjectId } = useProjects();
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<DocItem | null>(null);
  const [docVersions, setDocVersions] = useState<DocumentVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTag, setFilterTag] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterFormat, setFilterFormat] = useState("all");
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isOpenProjectModalOpen, setIsOpenProjectModalOpen] = useState(false);
  const [isMobilePreviewOpen, setIsMobilePreviewOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTag, setUploadTag] = useState<AccessTag>("internal");
  const [uploading, setUploading] = useState(false);

  const {
    config: opConfig,
    syncing: opSyncing,
    progress: opProgress,
    jobMessage: opJobMessage,
    triggerSync: triggerOpSync,
  } = useOpenProjectSync(activeProjectId);

  // Sync real documents from backend
  const loadRealDocuments = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    try {
      const realDocs: DocumentSummary[] = await listProjectDocuments(activeProjectId);
      if (realDocs && realDocs.length > 0) {
        const mapped: DocItem[] = realDocs.map((d) => {
          const ext = d.title.split(".").pop()?.toLowerCase();
          const format = ext === "pdf" ? "pdf" : ext === "md" ? "md" : ext === "json" ? "json" : "docx";
          const tagType: DocItem["tagType"] =
            d.latest_access_tag === "confidential"
              ? "confidential"
              : d.latest_access_tag === "public"
              ? "public"
              : "internal";

          return {
            id: d.id,
            name: d.title,
            category: `Phiên bản v${d.latest_version_number || 1}`,
            tag:
              d.latest_access_tag === "confidential"
                ? t("documents.access_confidential", "Tài liệu bảo mật")
                : d.latest_access_tag === "internal"
                ? t("documents.access_internal", "Toàn bộ nhân viên")
                : t("documents.tag_public_option", "Công khai / Public"),
            tagType,
            size: "Đã index vector",
            author: "Hệ thống RAG",
            date: d.latest_uploaded_at ? new Date(d.latest_uploaded_at).toLocaleDateString("vi-VN") : "Hôm nay",
            status: "ready",
            format,
            summary: `Tài liệu tri thức nạp vào hệ thống RAG cho dự án với ${d.version_count} phiên bản được kiểm soát phân quyền strictly.`,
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
  }, [activeProjectId, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadRealDocuments();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadRealDocuments]);

  // When selected doc changes, load its real versions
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

  // Handle preview or download real file from MinIO
  const handleOpenFile = async (disposition: "inline" | "attachment") => {
    if (!selectedDoc) return;
    try {
      const latestVersion = docVersions[0];
      if (!latestVersion) {
        message.warning(t("documents.no_version_available", "Chưa có phiên bản khả dụng để tải xuống."));
        return;
      }
      const urlInfo = await getVersionUrl(selectedDoc.id, latestVersion.id, disposition);
      if (urlInfo?.url) {
        window.open(urlInfo.url, "_blank");
      }
    } catch (err: any) {
      message.error(t("documents.storage_fetch_error", `Không thể lấy đường dẫn tệp: ${err.message}`));
    }
  };

  // Filters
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

      const matchStatus = filterStatus === "all" || item.status === filterStatus;
      const matchFormat = filterFormat === "all" || item.format === filterFormat;

      return matchSearch && matchTag && matchStatus && matchFormat;
    });
  }, [docs, searchQuery, filterTag, filterStatus, filterFormat]);

  const [targetDocForVersion, setTargetDocForVersion] = useState<DocItem | null>(null);

  const handleDeleteDocument = (docId: string, docName: string) => {
    Modal.confirm({
      title: t("documents.delete_document_title", "Xóa tài liệu?"),
      content: t("documents.delete_document_confirm", `Bạn có chắc muốn xóa vĩnh viễn tài liệu "${docName}" và toàn bộ phiên bản?`),
      okText: t("common.delete", "Xóa"),
      okType: "danger",
      cancelText: t("common.cancel", "Hủy"),
      async onOk() {
        try {
          await deleteDocument(docId);
          message.success(t("documents.delete_success", `Đã xóa tài liệu "${docName}"`));
          await loadRealDocuments();
        } catch (err: any) {
          message.error(t("documents.delete_error", `Lỗi khi xóa tài liệu: ${err.message}`));
        }
      },
    });
  };

  const handleDeleteVersion = (docId: string, versionId: string, verNum: number) => {
    Modal.confirm({
      title: t("documents.delete_version_title", "Xóa phiên bản?"),
      content: t("documents.delete_version_confirm", `Bạn có chắc muốn xóa phiên bản v${verNum}?`),
      okText: t("common.delete", "Xóa"),
      okType: "danger",
      cancelText: t("common.cancel", "Hủy"),
      async onOk() {
        try {
          await deleteDocumentVersion(docId, versionId);
          message.success(t("documents.delete_version_success", `Đã xóa phiên bản v${verNum}`));
          await loadRealDocuments();
          if (selectedDoc) {
            const updated = await listVersions(docId);
            setDocVersions(updated);
          }
        } catch (err: any) {
          message.error(t("documents.delete_error", `Lỗi khi xóa phiên bản: ${err.message}`));
        }
      },
    });
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile || !activeProjectId) return;

    const currentFile = uploadFile;
    const fileName = currentFile.name;
    const toastKey = `upload-${Date.now()}`;

    setUploading(true);
    try {
      const parentDocId = targetDocForVersion ? targetDocForVersion.id : null;
      const ingestRes = await uploadDocument(currentFile, activeProjectId, uploadTag, parentDocId);
      setIsUploadModalOpen(false);
      setUploadFile(null);
      setTargetDocForVersion(null);

      message.loading({
        content: t("documents.ingesting_start", `Đang phân tích & trích xuất vector cho "${fileName}"...`),
        key: toastKey,
        duration: 0,
      });

      // Poll ingestion job until finished
      if (ingestRes?.job_id) {
        const jobId = ingestRes.job_id;
        const interval = setInterval(async () => {
          try {
            const status = await getIngestStatus(jobId);
            if (status.status === "done") {
              clearInterval(interval);
              message.success({
                content: t("documents.ingest_done", `Tài liệu "${fileName}" đã được xử lý và lập chỉ mục thành công!`),
                key: toastKey,
                duration: 3,
              });
              await loadRealDocuments();
            } else if (status.status === "failed") {
              clearInterval(interval);
              message.error({
                content: t("documents.ingest_failed", `Xử lý tài liệu thất bại: ${status.error || "Lỗi không xác định"}`),
                key: toastKey,
                duration: 4,
              });
              await loadRealDocuments();
            }
          } catch {
            clearInterval(interval);
            message.destroy(toastKey);
            await loadRealDocuments();
          }
        }, 1500);
      } else {
        message.success({
          content: t("documents.ingest_done", `Tài liệu "${fileName}" đã được nạp thành công!`),
          key: toastKey,
          duration: 3,
        });
        await loadRealDocuments();
      }
    } catch (err: any) {
      message.error(t("documents.upload_error", `Đã xảy ra lỗi khi nạp tài liệu: ${err.message}`));
    } finally {
      setUploading(false);
    }
  };

  const uniqueAccessTags = new Set(docs.map((d) => d.tagType)).size;

  return (
    <AppShell>
      <div className="w-full p-3 sm:p-4 lg:p-6">
        <div className="flex flex-col w-full">
          {/* Header */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-space-md mb-space-md">
            <div className="flex flex-col gap-space-xs min-w-0">
              <div className="flex items-center gap-space-xs font-body-sm text-xs text-on-surface-variant">
                <span className="hover:text-primary cursor-pointer">{t("documents.breadcrumb_home", "Trang chủ")}</span>
                <span>/</span>
                <span className="hover:text-primary cursor-pointer">{t("documents.breadcrumb_project", "Dự án CS-RAG-01")}</span>
                <span>/</span>
                <span className="text-on-surface font-medium">{t("documents.breadcrumb_repo", "Kho lưu trữ tài liệu")}</span>
              </div>
              <div className="flex items-center gap-space-md mt-1">
                <div className="flex flex-col gap-1">
                  <h1 className="font-headline-lg text-lg sm:text-2xl text-on-surface font-bold tracking-tight">
                    {t("documents.page_title", "Kho tài liệu của dự án")}
                  </h1>
                  <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant">
                    {t("documents.page_subtitle", "Quản lý và nạp tài liệu vào cơ sở tri thức AI")}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex items-center flex-wrap gap-2">
              <button
                onClick={() => setIsOpenProjectModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container-lowest text-primary hover:bg-primary/5 transition-colors border border-primary/30 font-label-md text-xs sm:text-sm shadow-xs font-semibold"
              >
                <span className="material-symbols-outlined text-[18px]">sync_alt</span>
                <span>{t("documents.sync_openproject", "Đồng bộ OpenProject")}</span>
                {opConfig?.is_active && (
                  <span className="w-2 h-2 rounded-full bg-primary animate-pulse" title="Tích hợp đang kích hoạt"></span>
                )}
              </button>
              <button
                onClick={() => loadRealDocuments()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container-lowest text-on-surface font-label-md text-xs sm:text-sm shadow-xs hover:bg-surface-container-high transition-colors border border-outline-variant/30"
              >
                <span className="material-symbols-outlined text-[18px]">sync</span>
                <span>{t("documents.reindex_all", "Re-index toàn bộ")}</span>
              </button>
              <button
                onClick={() => setIsUploadModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs sm:text-sm shadow-xs transition-opacity font-semibold"
              >
                <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                <span>{t("documents.upload_document", "+ Tải lên tài liệu")}</span>
              </button>
            </div>
          </div>

          {/* 4 Metrics Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-space-md mb-space-md">
            <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-xs border border-outline-variant/30 flex flex-col justify-between">
              <div className="flex items-center justify-between text-on-surface-variant font-label-sm text-xs">
                <span>{t("documents.stat_total_docs", "Tổng tài liệu")}</span>
                <span className="material-symbols-outlined text-primary text-[20px]">folder_open</span>
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-headline-xl text-2xl font-bold text-on-surface">{docs.length}</span>
                <span className="text-primary font-code-sm text-xs font-semibold flex items-center gap-0.5">
                  <span className="material-symbols-outlined text-[14px]">check_circle</span>{" "}
                  Đã đồng bộ
                </span>
              </div>
            </div>

            <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-xs border border-outline-variant/30 flex flex-col justify-between">
              <div className="flex items-center justify-between text-on-surface-variant font-label-sm text-xs">
                <span>{t("documents.stat_ready_ai", "Đã sẵn sàng cho AI")}</span>
                <span className="material-symbols-outlined text-primary text-[20px]">check_circle</span>
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-headline-xl text-2xl font-bold text-primary">
                  {docs.length} {t("dashboard.unit_files", "tệp")}
                </span>
                <span className="text-on-surface-variant font-code-sm text-xs">100% indexed</span>
              </div>
            </div>

            <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-xs border border-outline-variant/30 flex flex-col justify-between">
              <div className="flex items-center justify-between text-on-surface-variant font-label-sm text-xs">
                <span>{t("documents.stat_permission_groups", "Nhóm quyền xem")}</span>
                <span className="material-symbols-outlined text-tertiary text-[20px]">group</span>
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-headline-xl text-2xl font-bold text-on-surface">
                  {uniqueAccessTags} Nhóm
                </span>
                <span className="px-1.5 py-0.5 bg-surface-container text-on-surface-variant rounded font-code-sm text-[10px] font-semibold">
                  {t("documents.stat_secured", "Được bảo mật")}
                </span>
              </div>
            </div>

            <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-xs border border-outline-variant/30 flex flex-col justify-between">
              <div className="flex items-center justify-between text-on-surface-variant font-label-sm text-xs">
                <span>Trạng thái MinIO</span>
                <span className="material-symbols-outlined text-outline text-[20px]">cloud_done</span>
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-headline-xl text-2xl font-bold text-on-surface">S3 Active</span>
                <span className="text-primary font-code-sm text-xs font-semibold">Encrypted</span>
              </div>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="bg-surface-container-lowest p-3.5 rounded-xl shadow-xs border border-outline-variant/30 mb-space-md">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative min-w-[240px] flex-1">
                  <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-outline text-[18px]">
                    search
                  </span>
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-surface-container-low font-body-sm text-xs text-on-surface placeholder:text-outline focus:outline-none focus:bg-surface-container-lowest focus:ring-1 focus:ring-primary border border-outline-variant/20"
                    placeholder={t("documents.search_placeholder", "Tìm kiếm tên tài liệu, nội dung...")}
                    type="text"
                  />
                </div>

                <div className="flex items-center gap-1 bg-surface-container-low px-2.5 py-1 rounded-lg border border-outline-variant/20">
                  <span className="font-label-sm text-xs text-on-surface-variant">{t("documents.filter_access", "Quyền xem:")}</span>
                  <select
                    value={filterTag}
                    onChange={(e) => setFilterTag(e.target.value)}
                    className="bg-transparent font-body-sm text-xs text-on-surface focus:outline-none cursor-pointer"
                  >
                    <option value="all">{t("documents.all_access", "Tất cả quyền")}</option>
                    <option value="internal">{t("documents.access_internal", "Toàn bộ nhân viên")}</option>
                    <option value="confidential">{t("documents.access_confidential", "Tài liệu bảo mật")}</option>
                    <option value="public">{t("documents.tag_public_option", "Công khai / Public")}</option>
                  </select>
                </div>

                <div className="flex items-center gap-1 bg-surface-container-low px-2.5 py-1 rounded-lg border border-outline-variant/20">
                  <span className="font-label-sm text-xs text-on-surface-variant">{t("documents.filter_format", "Định dạng:")}</span>
                  <select
                    value={filterFormat}
                    onChange={(e) => setFilterFormat(e.target.value)}
                    className="bg-transparent font-body-sm text-xs text-on-surface focus:outline-none cursor-pointer"
                  >
                    <option value="all">{t("documents.all_formats", "Tất cả định dạng")}</option>
                    <option value="pdf">{t("documents.format_pdf", "PDF Document")}</option>
                    <option value="docx">{t("documents.format_docx", "Word (DOCX)")}</option>
                    <option value="md">{t("documents.format_md", "Markdown (.md)")}</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between lg:justify-end gap-3 text-on-surface-variant font-body-sm text-xs border-t lg:border-t-0 pt-2 lg:pt-0">
                <span className="px-2 py-0.5 rounded bg-surface-container text-on-surface font-medium">
                  {t("documents.showing_docs_count", { count: filteredDocs.length, defaultValue: `Hiển thị ${filteredDocs.length} tài liệu` })}
                </span>
                <button
                  onClick={() => loadRealDocuments()}
                  className="p-1 hover:bg-surface-container rounded transition-colors text-on-surface-variant"
                  title={t("documents.reload_list", "Tải lại danh sách")}
                >
                  <span className="material-symbols-outlined text-[18px]">refresh</span>
                </button>
              </div>
            </div>
          </div>

          {/* Main 2-Col Split: Table + Quick Preview */}
          {docs.length === 0 && !loading ? (
            <div className="bg-surface-container-lowest rounded-xl p-12 text-center border border-outline-variant/30 flex flex-col items-center justify-center gap-4">
              <div className="w-16 h-16 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-3xl">upload_file</span>
              </div>
              <div className="max-w-md">
                <h3 className="font-headline-sm text-lg font-bold text-on-surface">Chưa có tài liệu nào trong dự án</h3>
                <p className="font-body-sm text-xs text-on-surface-variant mt-1 leading-relaxed">
                  Tải lên tệp PDF, DOCX, TXT hoặc Markdown đầu tiên để hệ thống RAG tự động phân tích chunks, tạo embeddings và lập chỉ mục tìm kiếm thông minh.
                </p>
              </div>
              <button
                onClick={() => setIsUploadModalOpen(true)}
                className="px-5 py-2.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-semibold text-xs flex items-center gap-2 shadow-sm transition-all"
              >
                <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                <span>Tải lên tài liệu đầu tiên</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg items-start">
              {/* Table (Span 8) */}
              <div className="lg:col-span-8 flex flex-col bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 overflow-hidden">
                <div className="overflow-x-auto hidden md:block">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-surface-container-low font-label-md text-xs text-on-surface border-b border-surface-container-high">
                        <th className="py-2.5 px-3 font-semibold">{t("documents.col_name", "Tên tài liệu")}</th>
                        <th className="py-2.5 px-3 font-semibold">{t("documents.col_access", "Ai được xem?")}</th>
                        <th className="py-2.5 px-3 font-semibold">Phiên bản</th>
                        <th className="py-2.5 px-3 font-semibold">{t("documents.col_uploader_date", "Người tải & Ngày")}</th>
                        <th className="py-2.5 px-3 font-semibold">{t("documents.col_ai_status", "Trạng thái AI")}</th>
                        <th className="py-2.5 px-3 text-right font-semibold">{t("documents.col_actions", "Thao tác")}</th>
                      </tr>
                    </thead>
                    <tbody className="font-body-sm text-xs text-on-surface divide-y divide-surface-container-high/40">
                      {filteredDocs.map((item) => {
                        const isSelected = selectedDoc?.id === item.id;
                        return (
                          <tr
                            key={item.id}
                            onClick={() => setSelectedDoc(item)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? "bg-primary-fixed/20 hover:bg-primary-fixed/30" : "hover:bg-surface-container-low"
                            }`}
                          >
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-2">
                                <div
                                  className={`w-8 h-8 rounded flex items-center justify-center shrink-0 ${
                                    item.format === "pdf"
                                      ? "bg-error-container text-on-error-container"
                                      : item.format === "md"
                                      ? "bg-surface-container-high text-on-surface"
                                      : "bg-primary-fixed text-on-primary-fixed"
                                  }`}
                                >
                                  <span className="material-symbols-outlined text-[18px]">
                                    {item.format === "pdf"
                                      ? "picture_as_pdf"
                                      : item.format === "md"
                                      ? "description"
                                      : "article"}
                                  </span>
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <span
                                    className={`font-label-md text-xs font-semibold truncate max-w-[200px] ${
                                      isSelected ? "text-primary" : "text-on-surface"
                                    }`}
                                  >
                                    {item.name}
                                  </span>
                                  <span className="text-[11px] text-on-surface-variant truncate">{item.category}</span>
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-lg font-label-sm text-[11px] font-semibold inline-flex items-center gap-1 ${
                                  item.tagType === "confidential"
                                    ? "bg-error-container text-on-error-container"
                                    : item.tagType === "tier1"
                                    ? "bg-tertiary-fixed text-on-tertiary-fixed"
                                    : "bg-primary-fixed text-on-primary-fixed"
                                }`}
                              >
                                {item.tagType === "confidential" && (
                                  <span className="material-symbols-outlined text-[12px]">lock</span>
                                )}
                                {item.tag}
                              </span>
                            </td>

                            <td className="py-3 px-3 font-code-sm text-[11px] font-medium">
                              v{item.latestVersionNumber} ({item.versionCount} bản)
                            </td>

                            <td className="py-3 px-3">
                              <div className="flex flex-col">
                                <span className="font-medium text-[11px]">{item.author}</span>
                                <span className="text-on-surface-variant text-[10px]">{item.date}</span>
                              </div>
                            </td>

                            <td className="py-3 px-3">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary text-white font-label-sm text-[11px] font-semibold shadow-xs">
                                <span className="material-symbols-outlined text-[13px] text-white">check</span> {t("documents.status_ready", "Sẵn sàng")}
                              </span>
                            </td>

                              <td className="py-3 px-3 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedDoc(item);
                                    }}
                                    className="p-1.5 rounded hover:bg-surface-container-highest text-primary"
                                    title="Xem chi tiết"
                                  >
                                    <span className="material-symbols-outlined text-[18px]">visibility</span>
                                  </button>

                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setTargetDocForVersion(item);
                                      setIsUploadModalOpen(true);
                                    }}
                                    className="p-1.5 rounded hover:bg-surface-container-highest text-secondary"
                                    title={t("documents.upload_new_version", "+ Tải phiên bản mới")}
                                  >
                                    <span className="material-symbols-outlined text-[18px]">upgrade</span>
                                  </button>

                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleDeleteDocument(item.id, item.name);
                                    }}
                                    className="p-1.5 rounded hover:bg-error/10 text-error"
                                    title={t("documents.delete_document", "Xóa tài liệu")}
                                  >
                                    <span className="material-symbols-outlined text-[18px]">delete</span>
                                  </button>
                                </div>
                              </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card List (< md:) */}
                <div className="md:hidden divide-y divide-surface-container-high/40">
                  {filteredDocs.map((item) => {
                    const isSelected = selectedDoc?.id === item.id;
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          setSelectedDoc(item);
                          setIsMobilePreviewOpen(true);
                        }}
                        className={`p-3.5 space-y-2.5 cursor-pointer transition-colors ${
                          isSelected ? "bg-primary-fixed/20" : "hover:bg-surface-container-low"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                item.format === "pdf"
                                  ? "bg-error-container text-on-error-container"
                                  : item.format === "md"
                                  ? "bg-surface-container-high text-on-surface"
                                  : "bg-primary-fixed text-on-primary-fixed"
                              }`}
                            >
                              <span className="material-symbols-outlined text-[20px]">
                                {item.format === "pdf" ? "picture_as_pdf" : item.format === "md" ? "description" : "article"}
                              </span>
                            </div>
                            <div className="min-w-0">
                              <h4 className="font-label-md text-xs font-bold text-on-surface truncate">
                                {item.name}
                              </h4>
                              <p className="text-[11px] text-on-surface-variant truncate">
                                v{item.latestVersionNumber} ({item.versionCount} bản) · {item.date}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-lg font-label-sm text-[10px] font-semibold shrink-0 inline-flex items-center gap-1 ${
                              item.tagType === "confidential"
                                ? "bg-error-container text-on-error-container"
                                : item.tagType === "tier1"
                                ? "bg-tertiary-fixed text-on-tertiary-fixed"
                                : "bg-primary-fixed text-on-primary-fixed"
                            }`}
                          >
                            {item.tagType === "confidential" && <span className="material-symbols-outlined text-[11px]">lock</span>}
                            {item.tag}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1 text-xs">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-semibold">
                            <span className="material-symbols-outlined text-[12px]">check</span> {t("documents.status_ready", "Sẵn sàng")}
                          </span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDoc(item);
                              setIsMobilePreviewOpen(true);
                            }}
                            className="text-primary hover:underline font-semibold text-xs flex items-center gap-1"
                          >
                            <span>Chi tiết & Phiên bản</span>
                            <span className="material-symbols-outlined text-[14px]">chevron_right</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Table Footer */}
                <div className="p-3 bg-surface-container-lowest flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-surface-container-high/60">
                  <span className="text-on-surface-variant font-body-sm text-xs">
                    {t("documents.showing_docs_total", {
                      count: filteredDocs.length,
                      total: docs.length,
                      defaultValue: `Hiển thị ${filteredDocs.length} trong tổng số ${docs.length} tài liệu`,
                    })}
                  </span>
                  <div className="flex items-center gap-1 text-xs">
                    <span className="px-2 py-1 rounded bg-primary text-on-primary font-semibold">1</span>
                    <span className="text-on-surface-variant px-1">{t("documents.page_of", "/ 1 trang")}</span>
                  </div>
                </div>
              </div>

              {/* Quick Preview Panel (Span 4) */}
              <div className="lg:col-span-4 hidden lg:flex flex-col gap-space-md">
                {selectedDoc ? (
                  <div className="bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 p-space-md flex flex-col gap-3">
                    <div className="flex items-center justify-between pb-2 border-b border-surface-container-high">
                      <div className="flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-primary text-[20px]">menu_book</span>
                        <span className="font-headline-sm text-sm font-semibold text-on-surface">
                          {t("documents.quick_preview_title", "Xem nhanh nội dung tài liệu")}
                        </span>
                      </div>
                      <span className="font-label-sm text-[10px] px-2.5 py-0.5 rounded-full bg-primary text-white font-semibold shadow-xs">
                        {t("documents.ready_badge", "Đã sẵn sàng")}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 p-2 rounded-lg bg-surface-container-low">
                      <div
                        className={`w-10 h-10 rounded flex items-center justify-center shrink-0 ${
                          selectedDoc.format === "pdf"
                            ? "bg-error-container text-on-error-container"
                            : "bg-primary-fixed text-on-primary-fixed"
                        }`}
                      >
                        <span className="material-symbols-outlined text-[22px]">
                          {selectedDoc.format === "pdf" ? "picture_as_pdf" : "description"}
                        </span>
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="font-label-md text-xs font-semibold text-on-surface truncate">
                          {selectedDoc.name}
                        </span>
                        <span className="font-body-sm text-[11px] text-on-surface-variant">
                          v{selectedDoc.latestVersionNumber} · {selectedDoc.date}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-2 rounded-lg bg-surface-container-low flex flex-col gap-0.5">
                        <span className="text-[10px] uppercase font-semibold text-on-surface-variant">Phân quyền</span>
                        <span className="font-semibold text-primary">{selectedDoc.tag}</span>
                      </div>
                      <div className="p-2 rounded-lg bg-surface-container-low flex flex-col gap-0.5">
                        <span className="text-[10px] uppercase font-semibold text-on-surface-variant">Kích thước</span>
                        <span className="font-semibold text-on-surface">{selectedDoc.size}</span>
                      </div>
                    </div>

                    {/* Version History */}
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-label-md text-xs font-semibold text-on-surface flex items-center gap-1">
                          <span className="material-symbols-outlined text-primary text-[16px]">history</span>
                          {t("documents.version_history_title", "Lịch sử các phiên bản:")}
                        </span>
                        <button
                          onClick={() => {
                            setTargetDocForVersion(selectedDoc);
                            setIsUploadModalOpen(true);
                          }}
                          className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-0.5"
                        >
                          <span className="material-symbols-outlined text-[13px]">add</span>
                          {t("documents.upload_new_version", "+ Tải bản mới")}
                        </button>
                      </div>

                      {docVersions.length > 0 && (
                        <div className="flex flex-col gap-1 max-h-44 overflow-y-auto">
                          {docVersions.map((v) => (
                            <div
                              key={v.id}
                              className="p-2 rounded bg-surface-container-low text-xs text-on-surface flex items-center justify-between group"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-code-sm font-semibold">v{v.version_number}</span>
                                <span className="text-[11px] text-on-surface-variant">
                                  {v.size_bytes ? `${(v.size_bytes / 1024).toFixed(1)} KB` : "N/A"}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] px-2 py-0.5 rounded bg-primary/10 text-primary font-medium">
                                  {v.access_tag}
                                </span>
                                <button
                                  onClick={() => void handleDeleteVersion(selectedDoc.id, v.id, v.version_number)}
                                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-error/10 text-error transition-opacity"
                                  title={t("documents.delete_version", "Xóa phiên bản")}
                                >
                                  <span className="material-symbols-outlined text-[14px]">delete</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-surface-container-high">
                      <button
                        onClick={() => handleOpenFile("inline")}
                        className="flex-1 flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-primary text-on-primary font-label-md text-xs font-semibold hover:opacity-95 transition-opacity"
                      >
                        <span className="material-symbols-outlined text-[16px]">visibility</span>
                        <span>Xem tệp gốc</span>
                      </button>
                      <button
                        onClick={() => handleOpenFile("attachment")}
                        className="flex-1 flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface font-label-md text-xs font-medium transition-colors"
                      >
                        <span className="material-symbols-outlined text-[16px]">download</span>
                        <span>Tải tệp về</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-surface-container-lowest rounded-xl shadow-xs border border-outline-variant/30 p-space-md text-center py-8 text-xs text-on-surface-variant">
                    Chọn một tài liệu trong bảng để xem chi tiết phiên bản và tải xuống.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Quick Preview Modal (< lg:) */}
      {isMobilePreviewOpen && selectedDoc && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs lg:hidden">
          <div className="bg-surface-container-lowest rounded-t-2xl sm:rounded-2xl p-5 shadow-2xl border border-outline-variant/30 w-full max-w-lg max-h-[85vh] flex flex-col space-y-4 animate-in slide-in-from-bottom sm:zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-surface-container-high pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-primary text-[20px] shrink-0">menu_book</span>
                <h3 className="font-headline-sm text-sm font-bold text-on-surface truncate">
                  {selectedDoc.name}
                </h3>
              </div>
              <button
                onClick={() => setIsMobilePreviewOpen(false)}
                className="p-1 rounded-lg text-on-surface-variant hover:bg-surface-container-high shrink-0"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="overflow-y-auto space-y-3.5 pr-1">
              <div className="flex items-center gap-2.5 p-2.5 rounded-lg bg-surface-container-low">
                <div
                  className={`w-10 h-10 rounded flex items-center justify-center shrink-0 ${
                    selectedDoc.format === "pdf"
                      ? "bg-error-container text-on-error-container"
                      : "bg-primary-fixed text-on-primary-fixed"
                  }`}
                >
                  <span className="material-symbols-outlined text-[22px]">
                    {selectedDoc.format === "pdf" ? "picture_as_pdf" : "description"}
                  </span>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-label-md text-xs font-semibold text-on-surface truncate">
                    {selectedDoc.name}
                  </span>
                  <span className="font-body-sm text-[11px] text-on-surface-variant">
                    v{selectedDoc.latestVersionNumber} · {selectedDoc.date}
                  </span>
                </div>
              </div>

              {/* Version History */}
              {docVersions.length > 0 && (
                <div className="space-y-1.5">
                  <span className="font-label-md text-xs font-semibold text-on-surface flex items-center gap-1">
                    <span className="material-symbols-outlined text-primary text-[16px]">history</span>
                    Lịch sử các phiên bản:
                  </span>
                  <div className="space-y-1 max-h-48 overflow-y-auto">
                    {docVersions.map((v) => (
                      <div
                        key={v.id}
                        className="p-2.5 rounded-lg bg-surface-container-low text-xs text-on-surface flex items-center justify-between"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-code-sm font-bold">v{v.version_number}</span>
                          <span className="text-[11px] text-on-surface-variant">
                            {v.size_bytes ? `${(v.size_bytes / 1024).toFixed(1)} KB` : "N/A"}
                          </span>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-primary/10 text-primary font-semibold">
                          {v.access_tag}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="pt-2 flex flex-col gap-2">
                <button
                  onClick={() => handleOpenFile("attachment")}
                  className="w-full py-2.5 rounded-lg bg-primary hover:bg-primary-container text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <span className="material-symbols-outlined text-[18px]">download</span>
                  <span>Tải tệp bản mới nhất về</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upload Document Modal */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-xl border border-outline-variant/30 w-full max-w-lg space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container-high pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                </div>
                <h3 className="font-headline-sm text-base font-bold text-on-surface">
                  {targetDocForVersion
                    ? `${t("documents.upload_version_title", "Tải lên phiên bản mới")} (v${targetDocForVersion.latestVersionNumber + 1})`
                    : t("documents.upload_modal_title", "Tải lên tài liệu mới")}
                </h3>
              </div>
              <button
                onClick={() => {
                  setIsUploadModalOpen(false);
                  setTargetDocForVersion(null);
                }}
                className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="space-y-4">
              {/* Dropzone */}
              <div
                onClick={() => document.getElementById("fileInputModal")?.click()}
                className="border-2 border-dashed border-outline-variant/60 hover:border-primary rounded-xl p-6 text-center cursor-pointer bg-surface-container-low transition-colors space-y-2"
              >
                <span className="material-symbols-outlined text-primary text-4xl">upload_file</span>
                <p className="text-xs font-semibold text-on-surface">
                  {uploadFile ? uploadFile.name : t("documents.dropzone_prompt", "Nhấp hoặc kéo thả tệp PDF, DOCX, MD vào đây")}
                </p>
                <p className="text-[11px] text-on-surface-variant">{t("documents.dropzone_limit", "Hỗ trợ tối đa 50MB mỗi tệp")}</p>
                <input
                  id="fileInputModal"
                  type="file"
                  className="hidden"
                  accept=".pdf,.docx,.txt,.md"
                  onChange={(e) => {
                    if (e.target.files?.[0]) setUploadFile(e.target.files[0]);
                  }}
                />
              </div>

              {/* Tag Selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-on-surface">
                  {t("documents.specify_tag_label", "Chỉ định Access Tag (Quyền truy cập):")}
                </label>
                <select
                  value={uploadTag}
                  onChange={(e) => setUploadTag(e.target.value as AccessTag)}
                  className="w-full p-2 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs font-medium focus:ring-1 focus:ring-primary focus:outline-none"
                >
                  <option value="internal">{t("documents.tag_internal_option", "Toàn bộ nhân viên (Internal)")}</option>
                  <option value="confidential">{t("documents.tag_confidential_option", "Tài liệu bảo mật (Confidential / Tier-2)")}</option>
                  <option value="public">{t("documents.tag_public_option", "Công khai cho khách hàng (Public)")}</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-surface-container-high">
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high"
                >
                  {t("documents.cancel", "Hủy")}
                </button>
                <button
                  type="submit"
                  disabled={!uploadFile || uploading}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary-container disabled:opacity-50 flex items-center gap-1.5"
                >
                  {uploading && <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>}
                  <span>
                    {uploading
                      ? t("documents.uploading", "Đang xử lý vector...")
                      : t("documents.start_upload", "Bắt đầu nạp tài liệu")}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal OpenProject Sync Trigger */}
      {isOpenProjectModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-surface-container-lowest rounded-2xl shadow-xl border border-outline-variant/40 w-full max-w-lg flex flex-col overflow-hidden animate-in fade-in duration-200">
            <div className="p-4 bg-surface-container-low border-b border-surface-container-high flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]">sync_alt</span>
                </div>
                <div>
                  <h3 className="font-headline-sm text-sm font-bold text-on-surface">
                    Đồng bộ dữ liệu OpenProject
                  </h3>
                  <p className="font-body-sm text-[11px] text-on-surface-variant">
                    Tích hợp work packages, tickets và thành viên dự án
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsOpenProjectModalOpen(false)}
                className="p-1 rounded text-on-surface-variant hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="p-5 space-y-4 bg-surface text-xs">
              {/* Configuration summary */}
              <div className="bg-surface-container-low rounded-xl p-3.5 border border-outline-variant/30 space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-surface-container-high/60">
                  <span className="text-on-surface-variant font-medium">Trạng thái liên kết</span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      opConfig?.is_active
                        ? "bg-primary/10 text-primary border border-primary/20"
                        : "bg-surface-container-high text-on-surface-variant"
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${opConfig?.is_active ? "bg-primary" : "bg-outline"}`}></span>
                    {opConfig?.is_active ? "Đang kích hoạt" : "Chưa kích hoạt"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">OpenProject Host</span>
                  <span className="font-mono text-on-surface font-medium truncate max-w-[220px]">
                    {opConfig?.base_url || "Chưa thiết lập"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">Mã dự án (Identifier)</span>
                  <span className="font-mono text-on-surface font-medium">
                    {opConfig?.openproject_project_identifier || activeProjectId || "N/A"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">Đồng bộ gần nhất</span>
                  <span className="text-on-surface font-medium">
                    {opConfig?.last_synced_at
                      ? new Date(opConfig.last_synced_at).toLocaleString("vi-VN")
                      : "Chưa từng đồng bộ"}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-primary/5 rounded-lg border border-primary/20 text-on-surface-variant leading-relaxed">
                <p className="font-semibold text-primary mb-1 flex items-center gap-1">
                  <span className="material-symbols-outlined text-[15px]">info</span>
                  <span>Cơ chế đồng bộ 2 chiều:</span>
                </p>
                Hệ thống sẽ tải toàn bộ work packages, tickets và attachments từ OpenProject, chuyển thành các chunk vector 384 chiều, đồng thời tự động cập nhật người phụ trách vào danh sách thành viên dự án.
              </div>

              {(opSyncing || (opProgress > 0 && opProgress < 100)) && (
                <div className="p-3 bg-surface-container-low border border-primary/20 rounded-lg space-y-2">
                  <div className="flex justify-between items-center text-xs font-semibold text-primary">
                    <span className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
                      <span>{opJobMessage || "Đang xử lý đồng bộ Work Packages và thành viên..."}</span>
                    </span>
                    <span className="font-mono">{opProgress}%</span>
                  </div>
                  <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-primary h-2 rounded-full transition-all duration-300 ease-out"
                      style={{ width: `${opProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="p-3 bg-surface-container-low border-t border-surface-container-high flex items-center justify-between gap-2">
              <Link
                href="/settings"
                className="text-primary hover:underline font-label-md text-xs font-semibold flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-[15px]">settings</span>
                <span>Cấu hình API Key</span>
              </Link>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsOpenProjectModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-on-surface-variant hover:bg-surface-container-high"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={opSyncing || !opConfig?.base_url}
                  onClick={async () => {
                    await triggerOpSync();
                    await loadRealDocuments();
                  }}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-primary hover:bg-primary-container text-on-primary disabled:opacity-50 flex items-center gap-1.5 shadow-xs"
                >
                  {opSyncing ? (
                    <>
                      <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
                      <span>Đang đồng bộ...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[16px]">sync</span>
                      <span>Bắt đầu đồng bộ</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
