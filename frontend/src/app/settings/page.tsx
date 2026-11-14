"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/modules/shared/components/AppShell";
import { PageAccessGuard } from "@/modules/shared/components/PageAccessGuard";
import { Breadcrumb } from "@/modules/shared/components/Breadcrumb";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { listProjectDocuments, getProjectStats } from "@/modules/projects/api/projectApi";
import { OpenProjectSyncCard } from "@/modules/openproject/components/OpenProjectSyncCard";
import { apiFetch } from "@/modules/shared/api/client";

export default function SettingsPage() {
  const { t } = useTranslation();
  const { activeProject, activeProjectId } = useProjects();
  const [healthStatus, setHealthStatus] = useState<"checking" | "connected" | "disconnected">("checking");
  const [docCount, setDocCount] = useState<number>(0);
  const [chunkCount, setChunkCount] = useState<number>(0);

  const checkHealthAndStats = useCallback(async () => {
    try {
      const res = await apiFetch("/health", { skipAuthRedirect: true });
      setHealthStatus(res.ok ? "connected" : "disconnected");
    } catch {
      setHealthStatus("disconnected");
    }

    if (activeProjectId) {
      try {
        const [docs, stats] = await Promise.all([
          listProjectDocuments(activeProjectId).catch(() => []),
          getProjectStats(activeProjectId).catch(() => ({ total_chunks: 0 })),
        ]);
        setDocCount(docs.length);
        if ("total_chunks" in stats) {
          setChunkCount(stats.total_chunks);
        }
      } catch {
        // silent fallback
      }
    }
  }, [activeProjectId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void checkHealthAndStats();
    }, 0);
    return () => clearTimeout(timer);
  }, [checkHealthAndStats]);

  return (
    <AppShell>
      <PageAccessGuard
        requiredActions={["project:update", "openproject:config", "openproject:sync"]}
        match="any"
      >
        <div className="w-full p-3 sm:p-4 lg:p-6">
          <div className="flex flex-col w-full gap-4 sm:gap-6">
            {/* Header */}
            <div className="bg-surface-container-lowest p-space-md sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30 flex flex-col gap-1">
              <Breadcrumb
                items={[
                  { label: t("common.home", "Trang chủ"), href: "/", icon: "home" },
                  {
                    label:
                      activeProject?.name ||
                      activeProjectId ||
                      t("settings.breadcrumb_project", "Dự án"),
                    href: "/",
                  },
                  { label: t("settings.breadcrumb_settings", "Cài đặt Index & Vector DB") },
                ]}
              />
              <h1 className="font-headline-sm text-xl sm:text-2xl text-on-surface font-bold tracking-tight mt-1">
                {t("settings.title", "Cài đặt Không gian & Cấu hình RAG")}
              </h1>
              <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                {t(
                  "settings.subtitle",
                  "Thông số thực tế hệ thống RAG và tích hợp đồng bộ dữ liệu dự án OpenProject."
                )}
              </p>
            </div>

            <div className="space-y-space-lg">
              {/* Vector DB & Infrastructure Status */}
              <div className="bg-surface-container-lowest p-space-md sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-surface-container-high">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[22px]">database</span>
                    <h2 className="font-headline-sm text-sm font-bold text-on-surface">
                      {t("settings.section_vector_db", "Cơ sở Dữ liệu & Trạng thái Kết nối")}
                    </h2>
                  </div>
                  {healthStatus === "connected" && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow-xs whitespace-nowrap">
                      <span className="material-symbols-outlined text-[14px]">check_circle</span>
                      <span>{t("settings.connected_status", "Đã kết nối PostgreSQL & Vector")}</span>
                    </span>
                  )}
                  {healthStatus === "checking" && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant text-xs font-semibold whitespace-nowrap">
                      <span className="material-symbols-outlined text-[14px] animate-spin">refresh</span>
                      <span>{t("settings.checking_status", "Đang kiểm tra...")}</span>
                    </span>
                  )}
                  {healthStatus === "disconnected" && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container text-xs font-semibold whitespace-nowrap">
                      <span className="material-symbols-outlined text-[14px]">error</span>
                      <span>{t("settings.disconnected_status", "Mất kết nối")}</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-space-md">
                  <div className="p-3 bg-surface-container-low rounded-lg space-y-1 border border-outline-variant/20">
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      {t("settings.spec_vector_tech", "Công nghệ Vector")}
                    </span>
                    <p className="text-xs font-bold text-on-surface">PostgreSQL 16 + pgvector</p>
                    <p className="text-[10px] text-on-surface-variant">
                      {t("settings.spec_vector_index_desc", "Cosine Distance · Hybrid Vector + FTS")}
                    </p>
                  </div>
                  <div className="p-3 bg-surface-container-low rounded-lg space-y-1 border border-outline-variant/20">
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      {t("settings.spec_file_storage", "Lưu trữ tệp gốc")}
                    </span>
                    <p className="text-xs font-bold text-on-surface">MinIO S3 Storage</p>
                    <p className="text-[10px] text-on-surface-variant font-code-sm">
                      ragapp-documents
                    </p>
                  </div>
                  <div className="p-3 bg-surface-container-low rounded-lg space-y-1 border border-outline-variant/20">
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      {t("settings.spec_index_scale", "Quy mô chỉ mục")}
                    </span>
                    <p className="text-xs font-bold text-primary">
                      {t("dashboard.docs_in_kb", {
                        count: docCount,
                        defaultValue: "{{count}} tài liệu",
                      })}{" "}
                      · {chunkCount.toLocaleString()} chunks
                    </p>
                    <p className="text-[10px] text-on-surface-variant">
                      {t("settings.current_project", {
                        name: activeProject?.name || t("settings.current_default", "Hiện tại"),
                        defaultValue: `Dự án: ${activeProject?.name || "Hiện tại"}`,
                      })}
                    </p>
                  </div>
                </div>
              </div>

              {/* Real Pipeline Configuration Specifications */}
              <div className="bg-surface-container-lowest p-space-md sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-surface-container-high">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-primary text-[22px]">tune</span>
                    <h2 className="font-headline-sm text-sm font-bold text-on-surface">
                      {t(
                        "settings.pipeline_config_title",
                        "Thông số Cấu hình RAG Pipeline (Áp dụng theo Source Code)"
                      )}
                    </h2>
                  </div>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-primary/10 text-primary font-semibold font-code-sm">
                    core.config.Settings
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-space-md">
                  <div className="p-3 bg-surface-container-low rounded-lg space-y-1 border border-outline-variant/20">
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      {t("settings.spec_embedding_model", "Mô hình Nhúng (Embedding)")}
                    </span>
                    <p className="text-xs font-bold text-primary font-code-sm">
                      sentence-transformers/all-MiniLM-L6-v2
                    </p>
                    <p className="text-[10px] text-on-surface-variant">
                      {t("settings.spec_vector_dim", "Số chiều Vector: 384 dims (Cosine)")}
                    </p>
                  </div>

                  <div className="p-3 bg-surface-container-low rounded-lg space-y-1 border border-outline-variant/20">
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      {t("settings.spec_chunking_strategy", "Chiến lược Cắt đoạn (Chunking)")}
                    </span>
                    <p className="text-xs font-bold text-on-surface">
                      {t("settings.spec_chunking_name", "Fixed Window & Structure-Aware")}
                    </p>
                    <p className="text-[10px] text-on-surface-variant">
                      {t("settings.spec_chunk_window", "Cửa sổ: 384 tokens · Gối đầu: 15% (~57 tokens)")}
                    </p>
                  </div>

                  <div className="p-3 bg-surface-container-low rounded-lg space-y-1 border border-outline-variant/20">
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      {t("settings.spec_retrieval_strategy", "Chiến lược Truy xuất (Retrieval)")}
                    </span>
                    <p className="text-xs font-bold text-on-surface">
                      {t("settings.spec_retrieval_name", "Hybrid Search (Vector kNN + BM25 FTS)")}
                    </p>
                    <p className="text-[10px] text-on-surface-variant">
                      {t("settings.spec_topk_candidates", "Top-k: 50 chunks ứng viên")}
                    </p>
                  </div>

                  <div className="p-3 bg-surface-container-low rounded-lg space-y-1 border border-outline-variant/20">
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      {t("settings.spec_rank_fusion", "Hợp nhất Thứ hạng (Rank Fusion)")}
                    </span>
                    <p className="text-xs font-bold text-on-surface">Reciprocal Rank Fusion (RRF)</p>
                    <p className="text-[10px] text-on-surface-variant">
                      {t("settings.spec_smooth_constant", "Hằng số làm mịn k: 60")}
                    </p>
                  </div>

                  <div className="p-3 bg-surface-container-low rounded-lg space-y-1 border border-outline-variant/20">
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      {t("settings.spec_reranker_module", "Mô đun Sắp xếp lại (Reranker)")}
                    </span>
                    <p className="text-xs font-bold text-on-surface">
                      {t("settings.spec_reranker_name", "RRF Score Reranker")}
                    </p>
                    <p className="text-[10px] text-on-surface-variant">
                      {t("settings.spec_topk_llm", "Top-k trả về LLM: 15 passages")}
                    </p>
                  </div>

                  <div className="p-3 bg-surface-container-low rounded-lg space-y-1 border border-outline-variant/20">
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      {t("settings.spec_guardrail", "Ngưỡng Chống Ảo giác (Guardrail)")}
                    </span>
                    <p className="text-xs font-bold text-primary font-code-sm">τ = 0.01</p>
                    <p className="text-[10px] text-on-surface-variant">
                      {t("settings.spec_guardrail_desc", "Từ chối trả lời nếu độ tự tin thấp")}
                    </p>
                  </div>
                </div>
              </div>

              {/* OpenProject Integration Card */}
              {activeProjectId && <OpenProjectSyncCard projectId={activeProjectId} />}
            </div>
          </div>
        </div>
      </PageAccessGuard>
    </AppShell>
  );
}
