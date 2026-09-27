"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { App, notification as antdNotification } from "antd";
import {
  deleteWireGuardConfigFile,
  getLatestProjectSyncJob,
  getOpenProjectConfig,
  getOpenProjectJobStatus,
  getOpenProjectServiceStatus,
  getWireGuardConfigStatus,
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

  const pollTimerRef = useRef<NodeJS.Timeout | null>(null);

  let appNotification: any = null;
  let appMessage: any = null;
  try {
    const app = App.useApp();
    appNotification = app?.notification;
    appMessage = app?.message;
  } catch {
    // App context fallback
  }
  const notify = appNotification || antdNotification;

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
    } catch (err: any) {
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
    } catch (err: any) {
      console.warn("Failed to load OpenProject configuration from DB:", err);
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
              message: "Đồng bộ OpenProject thành công",
              description: status.message,
              placement: "topRight",
            });
            await fetchConfig();
          } else if (status.status === "failed") {
            stopPolling();
            setSyncing(false);
            notify.error({
              message: "Đồng bộ OpenProject thất bại",
              description: status.error || status.message,
              placement: "topRight",
            });
          }
        } catch (err) {
          console.error("Error polling sync job status:", err);
        }
      }, 1000);
    },
    [fetchConfig, notify, stopPolling]
  );

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!projectId) {
        setConfig(null);
        setActiveJob(null);
        setSyncing(false);
        setProgress(0);
        setJobMessage("");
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
      } catch (err: any) {
        console.warn("Failed to load OpenProject configuration from DB:", err);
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
      if (appMessage?.success) {
        appMessage.success("Cấu hình tích hợp OpenProject đã được lưu thành công!");
      } else {
        notify.success({
          message: "Thành công",
          description: "Cấu hình tích hợp OpenProject đã được lưu vào cơ sở dữ liệu!",
          placement: "topRight",
        });
      }
    } catch (err: any) {
      if (appMessage?.error) {
        appMessage.error(err.message || "Không thể lưu cấu hình OpenProject");
      } else {
        notify.error({
          message: "Lỗi lưu cấu hình",
          description: err.message || "Không thể lưu cấu hình OpenProject",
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
    setJobMessage("Đang khởi tạo tiến trình đồng bộ OpenProject...");

    try {
      const jobResp = await triggerOpenProjectSyncJob(projectId);
      setProgress(jobResp.progress || 10);
      setJobMessage(jobResp.message || "Tiến trình đồng bộ đang chạy...");

      notify.info({
        message: "Bắt đầu tiến trình đồng bộ",
        description: "Hệ thống đang chạy ngầm đồng bộ Work Packages và thành viên. Bạn có thể tiếp tục làm việc bình thường.",
        placement: "topRight",
      });

      pollJobStatus(jobResp.job_id);
    } catch (err: any) {
      setSyncing(false);
      setProgress(0);
      notify.error({
        message: "Không thể bắt đầu đồng bộ",
        description: err.message || "Lỗi khi kích hoạt tiến trình đồng bộ OpenProject",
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
        message: "Cấu hình WireGuard VPN",
        description: resp.message,
        placement: "topRight",
      });
      return true;
    } catch (err: any) {
      notify.error({
        message: "Tải lên WireGuard thất bại",
        description: err.message || "Không thể nạp file cấu hình VPN",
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
        message: "WireGuard VPN",
        description: "Đã gỡ cấu hình WireGuard VPN thành công.",
        placement: "topRight",
      });
      return true;
    } catch (err: any) {
      notify.error({
        message: "Lỗi xóa cấu hình WireGuard",
        description: err.message || "Không thể gỡ file cấu hình VPN",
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
            message: "Kết nối thành công",
            description: res.message,
            placement: "topRight",
          });
        }
      } else {
        if (appMessage?.error) {
          appMessage.error(res.message);
        } else {
          notify.error({
            message: "Kết nối thất bại",
            description: res.message,
            placement: "topRight",
          });
        }
      }
      return res;
    } catch (err: any) {
      const errorMsg = err.message || "Không thể kiểm tra kết nối";
      if (appMessage?.error) {
        appMessage.error(errorMsg);
      } else {
        notify.error({
          message: "Lỗi kết nối",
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
