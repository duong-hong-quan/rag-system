"use client";

import { useState, useEffect, useCallback } from "react";
import { AppShell } from "@/modules/shared/components/AppShell";
import { useTranslation } from "react-i18next";
import { useProjects } from "@/modules/projects/hooks/useProjects";
import { listProjectDocuments, getProjectStats } from "@/modules/projects/api/projectApi";
import { useOpenProjectSync } from "@/modules/openproject/hooks/useOpenProjectSync";
import { API_BASE_URL } from "@/modules/shared/api/config";

export default function SettingsPage() {
  const { t } = useTranslation();
  const { activeProject, activeProjectId } = useProjects();
  const [healthStatus, setHealthStatus] = useState<"checking" | "connected" | "disconnected">("checking");
  const [docCount, setDocCount] = useState<number>(0);
  const [chunkCount, setChunkCount] = useState<number>(0);

  // OpenProject Integration form state
  const {
    config,
    serviceStatus: opServiceStatus,
    loading: opLoading,
    syncing: opSyncing,
    progress: opProgress,
    jobMessage: opJobMessage,
    activeJob: opActiveJob,
    saveConfig,
    triggerSync,
    testConnection,
    testingConnection: opTestingConnection,
    refreshServiceStatus: opRefreshServiceStatus,
  } = useOpenProjectSync(activeProjectId);
  const [opBaseUrl, setOpBaseUrl] = useState("https://community.openproject.org");
  const [opIdentifier, setOpIdentifier] = useState("");
  const [opApiKey, setOpApiKey] = useState("");
  const [opIsActive, setOpIsActive] = useState(true);
  const [showOpAdvanced, setShowOpAdvanced] = useState(false);
  const [showOpApiKey, setShowOpApiKey] = useState(false);
  const [isRefreshingOpStatus, setIsRefreshingOpStatus] = useState(false);

  const handleTestOpenProject = async () => {
    await testConnection({
      base_url: opBaseUrl.trim() || undefined,
      openproject_project_identifier: opIdentifier.trim() || undefined,
      api_key: opApiKey.trim(),
    });
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      if (config) {
        setOpBaseUrl(config.base_url || "https://community.openproject.org");
        setOpIdentifier(config.openproject_project_identifier || "");
        setOpApiKey(config.api_key || "");
        setOpIsActive(config.is_active ?? true);
      } else if (activeProjectId) {
        setOpIdentifier(activeProjectId);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [config, activeProjectId]);

  const checkHealthAndStats = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/health`);
      if (res.ok) {
        setHealthStatus("connected");
      } else {
        setHealthStatus("disconnected");
      }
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
      checkHealthAndStats();
    }, 0);
    return () => clearTimeout(timer);
  }, [checkHealthAndStats]);

  const handleSaveOpenProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    await saveConfig({
      base_url: opBaseUrl.trim() || undefined,
      openproject_project_identifier: opIdentifier.trim() || undefined,
      api_key: opApiKey.trim(),
      is_active: opIsActive,
    });
  };

  return (
    <AppShell>
      <div className="w-full p-3 sm:p-4 lg:p-6">
        <div className="flex flex-col w-full max-w-4xl gap-4 sm:gap-6">
          {/* Header */}
          <div className="bg-surface-container-lowest p-space-md sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30 flex flex-col gap-1">
            <div className="flex items-center gap-space-xs font-body-sm text-xs text-on-surface-variant">
              <span>{t("settings.breadcrumb_home", "Trang chủ")}</span>
              <span>/</span>
              <span>{activeProject?.name || activeProjectId || t("settings.breadcrumb_project", "Dự án")}</span>
              <span>/</span>
              <span className="text-on-surface font-medium">{t("settings.breadcrumb_settings", "Cài đặt")}</span>
            </div>
            <h1 className="font-headline-lg text-xl sm:text-2xl text-on-surface font-bold tracking-tight mt-1">
              {t("settings.title", "Cài đặt Không gian & Cấu hình RAG")}
            </h1>
            <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant leading-relaxed">
              {t("settings.subtitle", "Thông số thực tế hệ thống RAG và tích hợp đồng bộ dữ liệu dự án OpenProject.")}
            </p>
          </div>

          <div className="space-y-space-lg">
            {/* Vector DB & Infrastructure Status */}
            <div className="bg-surface-container-lowest p-space-md sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-surface-container-high">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[22px]">database</span>
                  <h2 className="font-headline-sm text-sm font-bold text-on-surface">
                    {t("settings.section_vector_db", "Cơ sở Dữ liệu & Trạng thái Kết nối")}
                  </h2>
                </div>
                {healthStatus === "connected" && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary text-white text-xs font-semibold shadow-xs">
                    <span className="material-symbols-outlined text-[14px] text-white">check_circle</span>
                    <span>{t("settings.connected_status", "Đã kết nối PostgreSQL & Vector")}</span>
                  </span>
                )}
                {healthStatus === "checking" && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant text-xs font-semibold">
                    <span className="material-symbols-outlined text-[14px] animate-spin">refresh</span>
                    <span>{t("settings.checking_status", "Đang kiểm tra...")}</span>
                  </span>
                )}
                {healthStatus === "disconnected" && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-error-container text-error text-xs font-semibold">
                    <span className="material-symbols-outlined text-[14px]">error</span>
                    <span>{t("settings.disconnected_status", "Mất kết nối")}</span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-space-md">
                <div className="p-3 bg-surface-container-low rounded-lg space-y-1">
                  <span className="text-[11px] text-on-surface-variant font-medium">{t("settings.spec_vector_tech", "Công nghệ Vector")}</span>
                  <p className="text-xs font-bold text-on-surface">PostgreSQL 16 + pgvector</p>
                  <p className="text-[10px] text-on-surface-variant">Cosine Distance / IVFFlat</p>
                </div>
                <div className="p-3 bg-surface-container-low rounded-lg space-y-1">
                  <span className="text-[11px] text-on-surface-variant font-medium">{t("settings.spec_file_storage", "Lưu trữ tệp gốc")}</span>
                  <p className="text-xs font-bold text-on-surface">MinIO S3 Storage</p>
                  <p className="text-[10px] text-on-surface-variant">Bucket: ragapp-documents</p>
                </div>
                <div className="p-3 bg-surface-container-low rounded-lg space-y-1">
                  <span className="text-[11px] text-on-surface-variant font-medium">{t("settings.spec_index_scale", "Quy mô chỉ mục")}</span>
                  <p className="text-xs font-bold text-primary">{t("dashboard.docs_in_kb", { count: docCount, defaultValue: "{{count}} tài liệu" })} · {chunkCount.toLocaleString()} chunks</p>
                  <p className="text-[10px] text-on-surface-variant">{t("settings.current_project", { name: activeProject?.name || t("settings.current_default", "Hiện tại"), defaultValue: `Dự án: ${activeProject?.name || "Hiện tại"}` })}</p>
                </div>
              </div>
            </div>

            {/* Real Pipeline Configuration Specifications */}
            <div className="bg-surface-container-lowest p-space-md sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-surface-container-high">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[22px]">tune</span>
                  <h2 className="font-headline-sm text-sm font-bold text-on-surface">
                    {t("settings.pipeline_config_title", "Thông số Cấu hình RAG Pipeline (Áp dụng theo Source Code)")}
                  </h2>
                </div>
                <span className="text-[11px] px-2 py-0.5 rounded bg-primary/10 text-primary font-semibold font-code-sm">
                  core.config.Settings
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-space-md">
                <div className="p-3 bg-surface-container-low rounded-lg space-y-1">
                  <span className="text-[11px] text-on-surface-variant font-medium">{t("settings.spec_embedding_model", "Mô hình Nhúng (Embedding)")}</span>
                  <p className="text-xs font-bold text-primary">sentence-transformers/all-MiniLM-L6-v2</p>
                  <p className="text-[10px] text-on-surface-variant">{t("settings.spec_vector_dim", "Số chiều Vector: 384 dims (Cosine)")}</p>
                </div>

                <div className="p-3 bg-surface-container-low rounded-lg space-y-1">
                  <span className="text-[11px] text-on-surface-variant font-medium">{t("settings.spec_chunking_strategy", "Chiến lược Cắt đoạn (Chunking)")}</span>
                  <p className="text-xs font-bold text-on-surface">Fixed Window Chunker</p>
                  <p className="text-[10px] text-on-surface-variant">{t("settings.spec_chunk_window", "Cửa sổ: 384 tokens · Gối đầu: 15% (~57 tokens)")}</p>
                </div>

                <div className="p-3 bg-surface-container-low rounded-lg space-y-1">
                  <span className="text-[11px] text-on-surface-variant font-medium">{t("settings.spec_retrieval_strategy", "Chiến lược Truy xuất (Retrieval)")}</span>
                  <p className="text-xs font-bold text-on-surface">Hybrid Search (Vector kNN + BM25 FTS)</p>
                  <p className="text-[10px] text-on-surface-variant">{t("settings.spec_topk_candidates", "Top-k: 50 chunks ứng viên")}</p>
                </div>

                <div className="p-3 bg-surface-container-low rounded-lg space-y-1">
                  <span className="text-[11px] text-on-surface-variant font-medium">{t("settings.spec_rank_fusion", "Hợp nhất Thứ hạng (Rank Fusion)")}</span>
                  <p className="text-xs font-bold text-on-surface">Reciprocal Rank Fusion (RRF)</p>
                  <p className="text-[10px] text-on-surface-variant">{t("settings.spec_smooth_constant", "Hằng số làm mịn k: 60")}</p>
                </div>

                <div className="p-3 bg-surface-container-low rounded-lg space-y-1">
                  <span className="text-[11px] text-on-surface-variant font-medium">{t("settings.spec_reranker_module", "Mô đun Sắp xếp lại (Reranker)")}</span>
                  <p className="text-xs font-bold text-on-surface">Identity Reranker (theo RRF Score)</p>
                  <p className="text-[10px] text-on-surface-variant">{t("settings.spec_topk_llm", "Top-k trả về LLM: 15 passages")}</p>
                </div>

                <div className="p-3 bg-surface-container-low rounded-lg space-y-1">
                  <span className="text-[11px] text-on-surface-variant font-medium">{t("settings.spec_guardrail", "Ngưỡng Chống Ảo giác (Guardrail)")}</span>
                  <p className="text-xs font-bold text-primary">Confidence Threshold τ = 0.01</p>
                  <p className="text-[10px] text-on-surface-variant">{t("settings.spec_guardrail_desc", "Từ chối trả lời nếu độ tự tin thấp")}</p>
                </div>
              </div>
            </div>

            {/* OpenProject Integration Configuration & Trigger */}
            <div className="bg-surface-container-lowest p-space-md sm:p-space-lg rounded-xl shadow-xs border border-outline-variant/30 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-surface-container-high">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[22px]">cloud_sync</span>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="font-headline-sm text-sm font-bold text-on-surface">
                        {t("openproject.integration_title", "Tích hợp & Đồng bộ OpenProject")}
                      </h2>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container-high text-on-surface-variant font-code-sm">
                        internal
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant">
                      Tự động nạp Work Packages, bình luận và đồng bộ người dùng vào dự án
                    </p>
                  </div>
                </div>
                {config?.last_synced_at && (
                  <span className="text-xs text-on-surface-variant font-code-sm">
                    Đồng bộ lần cuối: <strong>{new Date(config.last_synced_at).toLocaleString("vi-VN")}</strong>
                  </span>
                )}
              </div>

              {/* Whitelisted Worker Status Card */}
              <div className="bg-surface-container-low border border-outline-variant/30 rounded-xl p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="relative flex items-center justify-center">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          opServiceStatus?.is_healthy ? "bg-emerald-500" : "bg-amber-500"
                        }`}
                      />
                      {opServiceStatus?.is_healthy && (
                        <span className="absolute w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping opacity-75" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-on-surface">
                          {t("openproject.service_status_title", "Dịch vụ đồng bộ qua IP Cấp phép (Whitelisted Worker)")}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            opServiceStatus?.is_healthy
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20"
                              : "bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20"
                          }`}
                        >
                          {opServiceStatus?.is_healthy
                            ? t("openproject.service_status_online", "Đang hoạt động (Online)")
                            : t("openproject.service_status_offline", "Ngoại tuyến (Offline)")}
                        </span>
                      </div>
                      <p className="text-[11px] text-on-surface-variant mt-0.5">
                        {t(
                          "openproject.service_status_desc",
                          "Hệ thống tự động thực hiện đồng bộ qua máy chủ trung gian trên địa chỉ IP được cấp phép kết nối OpenProject. Bạn chỉ cần cấu hình x-api-key để phân quyền truy cập."
                        )}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      setIsRefreshingOpStatus(true);
                      try {
                        await opRefreshServiceStatus();
                      } finally {
                        setIsRefreshingOpStatus(false);
                      }
                    }}
                    disabled={isRefreshingOpStatus}
                    className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors shrink-0"
                    title="Làm mới trạng thái"
                  >
                    <span
                      className={`material-symbols-outlined text-[18px] ${
                        isRefreshingOpStatus ? "animate-spin" : ""
                      }`}
                    >
                      refresh
                    </span>
                  </button>
                </div>
              </div>

              <form onSubmit={handleSaveOpenProject} className="space-y-4">
                {/* Core Field: x-api-key */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-on-surface flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <span>{t("openproject.api_key_label", "Khóa xác thực API (x-api-key)")}</span>
                      <span className="text-error font-bold">*</span>
                    </span>
                    <span className="text-[11px] text-primary font-normal">
                      {opApiKey ? "✓ Đã điền khóa" : "Bắt buộc"}
                    </span>
                  </label>
                  <div className="relative">
                    <input
                      type={showOpApiKey ? "text" : "password"}
                      value={opApiKey}
                      onChange={(e) => setOpApiKey(e.target.value)}
                      placeholder={t(
                        "openproject.api_key_placeholder",
                        "Nhập OpenProject API Token (hoặc Personal Access Token)"
                      )}
                      className="w-full pl-3 pr-10 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30 text-xs font-mono text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOpApiKey(!showOpApiKey)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-on-surface-variant hover:text-on-surface transition-colors"
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {showOpApiKey ? "visibility_off" : "visibility"}
                      </span>
                    </button>
                  </div>
                  <span className="text-[11px] text-on-surface-variant mt-1 block">
                    {t(
                      "openproject.api_key_help",
                      "Lấy token tại OpenProject > My Account > Access Tokens. Dữ liệu đồng bộ sẽ tự động gán nhãn Access Tag: internal."
                    )}
                  </span>
                </div>

                {/* Collapsible Advanced Settings (Base URL & Identifier) */}
                <div className="border border-outline-variant/30 rounded-xl overflow-hidden bg-surface-container-low/50">
                  <button
                    type="button"
                    onClick={() => setShowOpAdvanced(!showOpAdvanced)}
                    className="w-full flex items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-on-surface hover:bg-surface-container-high/40 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-primary text-[18px]">tune</span>
                      <span>{t("openproject.advanced_title", "Cấu hình nâng cao (Instance URL & Project Identifier)")}</span>
                    </div>
                    <span
                      className={`material-symbols-outlined text-[18px] text-on-surface-variant transition-transform duration-200 ${
                        showOpAdvanced ? "rotate-180" : ""
                      }`}
                    >
                      expand_more
                    </span>
                  </button>

                  {showOpAdvanced && (
                    <div className="p-4 pt-2 border-t border-outline-variant/20 space-y-3 bg-surface-container-lowest">
                      <p className="text-[11px] text-on-surface-variant">
                        {t(
                          "openproject.advanced_desc",
                          "Tùy chọn ghi đè địa chỉ OpenProject Base URL hoặc mã định danh dự án. Mặc định hệ thống tự nhận diện theo dự án hiện tại."
                        )}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-on-surface block">
                            {t("openproject.base_url", "OpenProject Base URL")}
                          </label>
                          <input
                            type="text"
                            value={opBaseUrl}
                            onChange={(e) => setOpBaseUrl(e.target.value)}
                            placeholder="https://community.openproject.org"
                            className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-on-surface block">
                            {t("openproject.identifier", "Mã dự án OpenProject (Identifier)")}
                          </label>
                          <input
                            type="text"
                            value={opIdentifier}
                            onChange={(e) => setOpIdentifier(e.target.value)}
                            placeholder="e.g. sales-rag-project (để trống để tự lấy theo dự án)"
                            className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  )}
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

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-surface-container-high">
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-on-surface">
                    <input
                      type="checkbox"
                      checked={opIsActive}
                      onChange={(e) => setOpIsActive(e.target.checked)}
                      className="rounded text-primary focus:ring-primary"
                    />
                    <span>{t("settings.enable_auto_sync", "Kích hoạt tự động quét đồng bộ")}</span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2 justify-end">
                    <button
                      type="button"
                      onClick={handleTestOpenProject}
                      disabled={opTestingConnection}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface font-label-md text-xs font-semibold transition-colors disabled:opacity-50"
                    >
                      <span className={`material-symbols-outlined text-[16px] ${opTestingConnection ? "animate-spin" : ""}`}>
                        {opTestingConnection ? "sync" : "cable"}
                      </span>
                      <span>{opTestingConnection ? t("openproject.testing_connection", "Đang kiểm tra...") : t("openproject.test_connection", "Kiểm tra kết nối")}</span>
                    </button>
                    <button
                      type="submit"
                      disabled={opLoading}
                      className="px-4 py-2 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface font-label-md text-xs font-semibold transition-colors disabled:opacity-50"
                    >
                      {opLoading ? t("openproject.saving", "Đang lưu...") : t("openproject.save_config", "Lưu cấu hình")}
                    </button>
                    <button
                      type="button"
                      onClick={triggerSync}
                      disabled={opSyncing || !activeProjectId}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs font-semibold shadow-xs transition-all disabled:opacity-50"
                    >
                      <span className={`material-symbols-outlined text-[16px] ${opSyncing ? "animate-spin" : ""}`}>
                        sync
                      </span>
                      <span>{opSyncing ? t("openproject.syncing", "Đang đồng bộ...") : t("openproject.sync_now", "Đồng bộ ngay")}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
