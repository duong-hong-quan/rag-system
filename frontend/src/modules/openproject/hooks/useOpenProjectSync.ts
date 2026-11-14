"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { App, notification as antdNotification } from "antd";
import { useTranslation } from "react-i18next";
import {
  deleteWireGuardConfigFile,
  getLatestProjectSyncJob,
  getOpenProjectConfig,
  getOpenProjectJobStatus,
  getOpenProjectServiceStatus,
  saveOpenProjectConfig,
  testOpenProjectConnection,
  triggerOpenProjectSyncJob,
  uploadWireGuardConfigFile,
  type OpenProjectConfig,
  type OpenProjectConfigCreate,
  type OpenProjectServiceStatusResponse,
  type SyncJobStatusResponse,
  type WireGuardConfigResponse,
} from "../api/openprojectApi";

export function useOpenProjectSync(projectId: string | null) {
  const { t } = useTranslation();
  const [config, setConfig] = useState<OpenProjectConfig | null>(null);
  const [serviceStatus, setServiceStatus] = useState<OpenProjectServiceStatusResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [testingConnection, setTestingConnection] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [jobMessage, setJobMessage] = useState<string>("");
  const [activeJob, setActiveJob] = useState<SyncJobStatusResponse | null>(null);
  const [wireguardInfo, setWireguardInfo] = useState<WireGuardConfigResponse | null>(null);
  const [uploadingVpn, setUploadingVpn] = useState<boolean>(false);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const app = App.useApp();
  const notify = app?.notification || antdNotification;
  const appMessage = app?.message;

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchServiceStatus = useCallback(async () => {
    try {
      const status = await getOpenProjectServiceStatus();
      setServiceStatus(status);
      return status;
    } catch (err) {
      console.warn("Failed to check OpenProject sync service status:", err);
      return null;
    }
  }, []);

  const fetchConfig = useCallback(async () => {
    if (!projectId) {
      setConfig(null);
      return;
    }
    setLoading(true);
    try {
      const [data] = await Promise.all([
        getOpenProjectConfig(projectId),
        fetchServiceStatus(),
      ]);
      setConfig(data);
    } catch (err) {
      console.warn("Failed to load OpenProject configuration:", err);
      setConfig(null);
    } finally {
      setLoading(false);
    }
  }, [projectId, fetchServiceStatus]);

  const pollJobStatus = useCallback(
    (jobId: string) => {
      stopPolling();

      pollTimerRef.current = setInterval(async () => {
        try {
          const status = await getOpenProjectJobStatus(jobId);
          setActiveJob(status);
          setProgress(status.progress);
          setJobMessage(status.message);

          if (status.status === "done") {
            stopPolling();
            setSyncing(false);
            setProgress(100);
            notify.success({
              message: t("openproject.toast_sync_done_title", "Đồng bộ OpenProject thành công"),
              description: status.message,
              placement: "topRight",
            });
            await fetchConfig();
          } else if (status.status === "failed") {
            stopPolling();
            setSyncing(false);
            setProgress(0);
            notify.error({
              message: t("openproject.toast_sync_failed_title", "Đồng bộ OpenProject thất bại"),
              description: status.error || status.message,
              placement: "topRight",
            });
          }
        } catch (err) {
          console.error("Error polling sync job status:", err);
        }
      }, 1000);
    },
    [fetchConfig, notify, stopPolling, t]
  );

  useEffect(() => {
    let mounted = true;
    stopPolling();

    const load = async () => {
      await Promise.resolve();
      if (!mounted) return;
      // Immediately clear previous project state so credentials and progress never leak across projects
      setConfig(null);
      setActiveJob(null);
      setSyncing(false);
      setProgress(0);
      setJobMessage("");

      if (!projectId) {
        return;
      }
      setLoading(true);
      try {
        const [configData, latestJob, sStatus] = await Promise.all([
          getOpenProjectConfig(projectId),
          getLatestProjectSyncJob(projectId).catch(() => null),
          getOpenProjectServiceStatus().catch(() => null),
        ]);

        if (mounted) {
          setConfig(configData);
          if (sStatus) setServiceStatus(sStatus);
          if (latestJob && (latestJob.status === "running" || latestJob.status === "pending")) {
            setActiveJob(latestJob);
            setSyncing(true);
            setProgress(latestJob.progress);
            setJobMessage(latestJob.message);
            pollJobStatus(latestJob.job_id);
          } else if (latestJob) {
            setActiveJob(latestJob);
          }
        }
      } catch (err) {
        console.warn("Failed to load OpenProject configuration:", err);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void load();

    return () => {
      mounted = false;
      stopPolling();
    };
  }, [projectId, pollJobStatus, stopPolling]);

  const handleSaveConfig = async (values: OpenProjectConfigCreate) => {
    if (!projectId) return;
    setLoading(true);
    try {
      const updated = await saveOpenProjectConfig(projectId, values);
      setConfig(updated);
      const okMsg = t(
        "openproject.toast_save_success",
        "Cấu hình tích hợp OpenProject đã được lưu thành công!"
      );
      if (appMessage?.success) {
        appMessage.success(okMsg);
      } else {
        notify.success({
          message: t("common.saved", "Đã lưu"),
          description: okMsg,
          placement: "topRight",
        });
      }
    } catch (err: unknown) {
      const errMsg =
        (err instanceof Error && err.message) ||
        t("openproject.toast_save_error", "Không thể lưu cấu hình OpenProject");
      if (appMessage?.error) {
        appMessage.error(errMsg);
      } else {
        notify.error({
          message: t("common.error", "Lỗi"),
          description: errMsg,
          placement: "topRight",
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleTriggerSync = async () => {
    if (!projectId) return;
    setSyncing(true);
    setProgress(5);
    setJobMessage(
      t("openproject.sync_starting_msg", "Đang khởi tạo tiến trình đồng bộ OpenProject...")
    );

    try {
      const jobResp = await triggerOpenProjectSyncJob(projectId);
      setProgress(jobResp.progress || 10);
      setJobMessage(
        jobResp.message || t("openproject.syncing", "Đang đồng bộ...")
      );

      notify.info({
        message: t("openproject.toast_sync_started_title", "Bắt đầu tiến trình đồng bộ"),
        description: t(
          "openproject.toast_sync_started_desc",
          "Hệ thống đang chạy ngầm đồng bộ Work Packages và thành viên."
        ),
        placement: "topRight",
      });

      pollJobStatus(jobResp.job_id);
    } catch (err: unknown) {
      setSyncing(false);
      setProgress(0);
      const errMsg =
        (err instanceof Error && err.message) ||
        t("openproject.toast_sync_start_error", "Lỗi khi kích hoạt tiến trình đồng bộ OpenProject");
      notify.error({
        message: t("openproject.toast_sync_failed_title", "Đồng bộ OpenProject thất bại"),
        description: errMsg,
        placement: "topRight",
      });
    }
  };

  const handleUploadWireGuard = async (file: File) => {
    if (!projectId) return false;
    setUploadingVpn(true);
    try {
      const resp = await uploadWireGuardConfigFile(projectId, file);
      setWireguardInfo(resp);
      await fetchConfig();
      notify.success({
        message: t("openproject.vpn_title", "WireGuard VPN"),
        description: resp.message,
        placement: "topRight",
      });
      return true;
    } catch (err: unknown) {
      const errMsg =
        (err instanceof Error && err.message) ||
        t("openproject.vpn_upload_error", "Không thể nạp file cấu hình VPN");
      notify.error({
        message: t("common.error", "Lỗi"),
        description: errMsg,
        placement: "topRight",
      });
      return false;
    } finally {
      setUploadingVpn(false);
    }
  };

  const handleDeleteWireGuard = async () => {
    if (!projectId) return false;
    setUploadingVpn(true);
    try {
      const resp = await deleteWireGuardConfigFile(projectId);
      setWireguardInfo(resp);
      await fetchConfig();
      notify.success({
        message: t("openproject.vpn_title", "WireGuard VPN"),
        description: t("openproject.vpn_delete_success", "Đã gỡ cấu hình WireGuard VPN thành công."),
        placement: "topRight",
      });
      return true;
    } catch (err: unknown) {
      const errMsg =
        (err instanceof Error && err.message) ||
        t("openproject.vpn_delete_error", "Không thể gỡ file cấu hình VPN");
      notify.error({
        message: t("common.error", "Lỗi"),
        description: errMsg,
        placement: "topRight",
      });
      return false;
    } finally {
      setUploadingVpn(false);
    }
  };

  const handleTestConnection = async (params: {
    base_url?: string;
    api_key: string;
    openproject_project_identifier?: string;
  }) => {
    setTestingConnection(true);
    try {
      const res = await testOpenProjectConnection(params);
      if (res.success) {
        if (appMessage?.success) {
          appMessage.success(res.message);
        } else {
          notify.success({
            message: t("openproject.test_ok_title", "Kết nối thành công"),
            description: res.message,
            placement: "topRight",
          });
        }
      } else if (appMessage?.error) {
        appMessage.error(res.message);
      } else {
        notify.error({
          message: t("openproject.test_fail_title", "Kết nối thất bại"),
          description: res.message,
          placement: "topRight",
        });
      }
      return res;
    } catch (err: unknown) {
      const errorMsg =
        (err instanceof Error && err.message) ||
        t("openproject.test_fail_title", "Kết nối thất bại");
      if (appMessage?.error) {
        appMessage.error(errorMsg);
      } else {
        notify.error({
          message: t("openproject.test_fail_title", "Kết nối thất bại"),
          description: errorMsg,
          placement: "topRight",
        });
      }
      return { success: false, message: errorMsg };
    } finally {
      setTestingConnection(false);
    }
  };

  return {
    config,
    serviceStatus,
    loading,
    syncing,
    testingConnection,
    progress,
    jobMessage,
    activeJob,
    wireguardInfo,
    uploadingVpn,
    uploadWireGuard: handleUploadWireGuard,
    deleteWireGuard: handleDeleteWireGuard,
    saveConfig: handleSaveConfig,
    triggerSync: handleTriggerSync,
    testConnection: handleTestConnection,
    refreshConfig: fetchConfig,
    refreshServiceStatus: fetchServiceStatus,
  };
}
