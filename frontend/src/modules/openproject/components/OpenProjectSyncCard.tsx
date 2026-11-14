"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCan } from "@/modules/shared/auth/PermissionContext";
import { useOpenProjectSync } from "../hooks/useOpenProjectSync";

interface OpenProjectSyncCardProps {
  projectId: string;
  readOnly?: boolean;
}

const DEFAULT_OPENPROJECT_URL = "https://community.openproject.org";

export function OpenProjectSyncCard({ projectId, readOnly = false }: OpenProjectSyncCardProps) {
  const { t, i18n } = useTranslation();
  const { can } = useCan();
  const isSyncAllowed = can(["openproject:config", "openproject:sync"], "any");
  const isReadOnly = readOnly || !isSyncAllowed;
  const locale = i18n.language === "en" ? "en-US" : "vi-VN";

  const {
    config,
    serviceStatus,
    loading,
    syncing,
    testingConnection,
    progress,
    jobMessage,
    activeJob,
    saveConfig,
    triggerSync,
    testConnection,
    refreshServiceStatus,
  } = useOpenProjectSync(projectId);

  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState(DEFAULT_OPENPROJECT_URL);
  const [identifier, setIdentifier] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isRefreshingStatus, setIsRefreshingStatus] = useState(false);

  // Sync form state with active project's config and ALWAYS reset when config is null
  useEffect(() => {
    const timer = setTimeout(() => {
      if (config) {
        setApiKey(config.api_key || "");
        setBaseUrl(config.base_url || DEFAULT_OPENPROJECT_URL);
        setIdentifier(config.openproject_project_identifier || "");
      } else {
        setApiKey("");
        setBaseUrl(DEFAULT_OPENPROJECT_URL);
        setIdentifier("");
        setShowApiKey(false);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [config, projectId]);

  const handleTestConnection = async () => {
    if (isReadOnly) return;
    await testConnection({
      base_url: baseUrl.trim() || undefined,
      openproject_project_identifier: identifier.trim() || undefined,
      api_key: apiKey.trim(),
    });
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isReadOnly) return;
    await saveConfig({
      base_url: baseUrl.trim() || undefined,
      openproject_project_identifier: identifier.trim() || undefined,
      api_key: apiKey.trim(),
      is_active: config?.is_active ?? true,
    });
  };

  const handleRefreshServiceStatus = async () => {
    setIsRefreshingStatus(true);
    try {
      await refreshServiceStatus();
    } finally {
      setIsRefreshingStatus(false);
    }
  };

  const isServiceOnline = serviceStatus?.is_healthy ?? false;

  return (
    <div className="bg-surface-container-lowest border border-outline-variant/30 rounded-2xl p-space-md sm:p-space-lg shadow-xs space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-container-high/60">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shadow-xs shrink-0">
            <span className="material-symbols-outlined text-[24px]">cloud_sync</span>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-headline-sm text-base font-bold text-on-surface">
                {t("openproject.title", "Đồng bộ hóa OpenProject Tickets")}
              </h2>
              {config && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-secondary-container/30 text-secondary border border-secondary/30 whitespace-nowrap">
                  <span className="material-symbols-outlined text-[12px]">check_circle</span>
                  {t("openproject.cron_active", "Cronjob 15 phút")}
                </span>
              )}
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container-high text-on-surface-variant font-code-sm">
                internal
              </span>
            </div>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {t(
                "openproject.subtitle",
                "Tự động đồng bộ các task, Work Packages, và bình luận từ OpenProject vào RAG system"
              )}
            </p>
          </div>
        </div>

        {config?.last_synced_at && (
          <div className="text-left sm:text-right sm:self-center">
            <span className="text-[11px] text-on-surface-variant block">
              {t("openproject.last_synced", "Đồng bộ lần cuối:")}
            </span>
            <span className="text-xs font-semibold text-on-surface font-code-sm">
              {new Date(config.last_synced_at).toLocaleString(locale)}
            </span>
          </div>
        )}
      </div>

      {/* Whitelisted Microservice Status Card */}
      <div className="bg-surface-container-low border border-outline-variant/30 rounded-xl p-4 transition-all">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative flex items-center justify-center shrink-0">
              <span
                className={`w-3 h-3 rounded-full ${
                  isServiceOnline ? "bg-secondary" : "bg-tertiary"
                }`}
              />
              {isServiceOnline && (
                <span className="absolute w-3 h-3 rounded-full bg-secondary animate-ping opacity-75" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-on-surface">
                  {t(
                    "openproject.service_status_title",
                    "Dịch vụ đồng bộ qua IP Cấp phép (Whitelisted Worker)"
                  )}
                </span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${
                    isServiceOnline
                      ? "bg-secondary-container/30 text-secondary border border-secondary/30"
                      : "bg-tertiary-fixed/40 text-tertiary border border-tertiary/30"
                  }`}
                >
                  {isServiceOnline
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
            onClick={handleRefreshServiceStatus}
            disabled={isRefreshingStatus}
            className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors shrink-0 cursor-pointer"
            title={t("openproject.refresh_worker_tooltip", "Làm mới trạng thái worker")}
            aria-label={t("openproject.refresh_worker_tooltip", "Làm mới trạng thái worker")}
          >
            <span
              className={`material-symbols-outlined text-[18px] ${
                isRefreshingStatus ? "animate-spin" : ""
              }`}
            >
              refresh
            </span>
          </button>
        </div>

        {serviceStatus && (
          <div className="mt-2.5 pt-2 border-t border-outline-variant/20 flex flex-wrap items-center gap-4 text-[10px] text-on-surface-variant font-code-sm">
            <span>
              {t("openproject.worker_url_label", "URL Worker:")}{" "}
              <strong>{serviceStatus.service_url || "Local"}</strong>
            </span>
            <span>
              {t("openproject.worker_detail_label", "Chi tiết:")}{" "}
              <strong>{serviceStatus.message}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Read-only Alert Banner for Viewers */}
      {isReadOnly && (
        <div className="flex items-center gap-2.5 p-3 rounded-xl bg-tertiary-fixed/35 border border-tertiary/30 text-on-surface text-xs font-medium">
          <span className="material-symbols-outlined text-[20px] text-tertiary shrink-0">lock</span>
          <span>
            {t(
              "openproject.readonly_notice",
              "Bạn đang xem cấu hình OpenProject với quyền chỉ đọc. Chỉ Quản trị viên dự án mới có quyền thay đổi cấu hình hoặc kích hoạt đồng bộ."
            )}
          </span>
        </div>
      )}

      {/* Main Configuration Form */}
      <form onSubmit={handleSave} className="space-y-4">
        {/* Core Field: x-api-key */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-on-surface flex items-center justify-between">
            <span className="flex items-center gap-1">
              <span>{t("openproject.api_key_label", "Khóa xác thực API (x-api-key)")}</span>
              <span className="text-error font-bold">*</span>
            </span>
            <span className="text-[11px] text-primary font-normal inline-flex items-center gap-1">
              {apiKey ? (
                <>
                  <span className="material-symbols-outlined text-[13px]">check_circle</span>
                  <span>{t("openproject.key_filled", "Đã điền khóa")}</span>
                </>
              ) : (
                <span>{t("common.required", "Bắt buộc")}</span>
              )}
            </span>
          </label>
          <div className="relative">
            <input
              type={showApiKey ? "text" : "password"}
              value={apiKey}
              disabled={isReadOnly}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={t(
                "openproject.api_key_placeholder",
                "Nhập OpenProject API Token (hoặc Personal Access Token)"
              )}
              className="w-full pl-3 pr-10 py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/40 text-xs font-mono text-on-surface placeholder:text-outline focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            />
            <button
              type="button"
              onClick={() => setShowApiKey(!showApiKey)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
              aria-label={t("openproject.toggle_key_visibility", "Ẩn / hiện khóa API")}
            >
              <span className="material-symbols-outlined text-[18px]">
                {showApiKey ? "visibility_off" : "visibility"}
              </span>
            </button>
          </div>
          <p className="text-[11px] text-on-surface-variant leading-relaxed">
            {t(
              "openproject.api_key_help",
              "Lấy token tại OpenProject > My Account > Access Tokens. Dữ liệu đồng bộ sẽ tự động gán nhãn Access Tag: internal."
            )}
          </p>
        </div>

        {/* Collapsible Advanced Settings (Base URL & Identifier) */}
        <div className="border border-outline-variant/30 rounded-xl overflow-hidden bg-surface-container-low/50">
          <button
            type="button"
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="w-full flex items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-on-surface hover:bg-surface-container-high/40 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[18px]">tune</span>
              <span>
                {t(
                  "openproject.advanced_title",
                  "Cấu hình nâng cao (Instance URL & Project Identifier)"
                )}
              </span>
            </div>
            <span
              className={`material-symbols-outlined text-[18px] text-on-surface-variant transition-transform duration-200 ${
                showAdvanced ? "rotate-180" : ""
              }`}
            >
              expand_more
            </span>
          </button>

          {showAdvanced && (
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
                    value={baseUrl}
                    disabled={isReadOnly}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={DEFAULT_OPENPROJECT_URL}
                    className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-on-surface block">
                    {t("openproject.identifier", "Mã dự án OpenProject (Identifier)")}
                  </label>
                  <input
                    type="text"
                    value={identifier}
                    disabled={isReadOnly}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={t(
                      "openproject.identifier_placeholder",
                      "Ví dụ: sales-rag-project"
                    )}
                    className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface focus:ring-1 focus:ring-primary focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sync Progress Banner (only shown while actively syncing) */}
        {syncing && (
          <div className="p-3.5 bg-primary/5 border border-primary/20 rounded-xl space-y-2">
            <div className="flex justify-between items-center text-xs font-semibold text-primary">
              <span className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
                <span>
                  {jobMessage ||
                    t("openproject.sync_in_progress_msg", "Đang xử lý đồng bộ Work Packages...")}
                </span>
              </span>
              <span className="font-mono">{progress}%</span>
            </div>
            <div className="w-full bg-surface-container-high rounded-full h-2 overflow-hidden">
              <div
                className="h-2 rounded-full transition-all duration-300 bg-primary"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {/* Sync Failed Banner (clean non-spinning error state) */}
        {!syncing && activeJob?.status === "failed" && (
          <div className="p-3 rounded-xl bg-error-container/45 border border-error/30 flex items-center gap-2 text-xs text-error font-medium">
            <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
            <span>{activeJob.error || activeJob.message}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-surface-container-high/60">
          <div className="text-xs text-on-surface-variant">
            {config?.last_synced_at ? (
              <span>
                {t("openproject.last_synced", "Đồng bộ lần cuối:")}{" "}
                <strong className="text-on-surface font-code-sm">
                  {new Date(config.last_synced_at).toLocaleString(locale)}
                </strong>
              </span>
            ) : (
              <span>{t("openproject.never_synced", "Chưa từng đồng bộ")}</span>
            )}
          </div>

          {isReadOnly ? (
            <div className="flex items-center gap-1.5 text-xs text-on-surface-variant font-medium py-1">
              <span className="material-symbols-outlined text-[16px]">lock</span>
              <span>
                {t(
                  "openproject.readonly_actions_disabled",
                  "Chức năng chỉnh sửa và đồng bộ bị khóa cho vai trò Viewer"
                )}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testingConnection}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface font-label-md text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
              >
                <span
                  className={`material-symbols-outlined text-[16px] ${
                    testingConnection ? "animate-spin" : ""
                  }`}
                >
                  {testingConnection ? "sync" : "cable"}
                </span>
                <span>
                  {testingConnection
                    ? t("openproject.testing_connection", "Đang kiểm tra...")
                    : t("openproject.test_connection", "Kiểm tra kết nối")}
                </span>
              </button>

              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface font-label-md text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
              >
                <span className={`material-symbols-outlined text-[16px] ${loading ? "animate-spin" : ""}`}>
                  {loading ? "sync" : "save"}
                </span>
                <span>
                  {loading
                    ? t("openproject.saving", "Đang lưu...")
                    : t("openproject.save_config", "Lưu cấu hình")}
                </span>
              </button>

              <button
                type="button"
                onClick={triggerSync}
                disabled={syncing || !projectId}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-label-md text-xs font-semibold shadow-xs transition-all disabled:opacity-50 cursor-pointer"
              >
                <span className={`material-symbols-outlined text-[16px] ${syncing ? "animate-spin" : ""}`}>
                  sync
                </span>
                <span>
                  {syncing
                    ? t("openproject.syncing", "Đang đồng bộ...")
                    : t("openproject.sync_now", "Đồng bộ ngay")}
                </span>
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
