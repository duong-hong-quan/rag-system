"use client";

import { useCallback, useEffect, useState } from "react";
import { App } from "antd";
import {
  getOpenProjectConfig,
  saveOpenProjectConfig,
  triggerOpenProjectSync,
  type OpenProjectConfig,
  type OpenProjectConfigCreate,
} from "../api/openprojectApi";

export function useOpenProjectSync(projectId: string | null) {
  const [config, setConfig] = useState<OpenProjectConfig | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const { message } = App.useApp();

  const fetchConfig = useCallback(async () => {
    if (!projectId) {
      setConfig(null);
      return;
    }
    setLoading(true);
    try {
      const data = await getOpenProjectConfig(projectId);
      setConfig(data);
    } catch (err: any) {
      message.error(err.message || "Failed to load OpenProject configuration");
    } finally {
      setLoading(false);
    }
  }, [projectId, message]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!projectId) {
        setConfig(null);
        return;
      }
      setLoading(true);
      try {
        const data = await getOpenProjectConfig(projectId);
        if (mounted) setConfig(data);
      } catch (err: any) {
        if (mounted) message.error(err.message || "Failed to load OpenProject configuration");
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [projectId, message]);



  const handleSaveConfig = async (values: OpenProjectConfigCreate) => {
    if (!projectId) return;
    setLoading(true);
    try {
      const updated = await saveOpenProjectConfig(projectId, values);
      setConfig(updated);
      message.success("Cấu hình tích hợp OpenProject đã được lưu thành công!");
    } catch (err: any) {
      message.error(err.message || "Không thể lưu cấu hình OpenProject");
    } finally {
      setLoading(false);
    }
  };

  const handleTriggerSync = async () => {
    if (!projectId) return;
    setSyncing(true);
    try {
      const result = await triggerOpenProjectSync(projectId);
      message.success(result.message || `Đồng bộ thành công ${result.synced_count} tickets.`);
      await fetchConfig();
    } catch (err: any) {
      message.error(err.message || "Không thể đồng bộ dữ liệu OpenProject");
    } finally {
      setSyncing(false);
    }
  };

  return {
    config,
    loading,
    syncing,
    saveConfig: handleSaveConfig,
    triggerSync: handleTriggerSync,
    refreshConfig: fetchConfig,
  };
}
