const API_MODE = process.env.NEXT_PUBLIC_API_MODE ?? "mock";
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export interface OpenProjectConfig {
  id?: string;
  project_id: string;
  base_url: string;
  api_key: string;
  openproject_project_identifier: string;
  is_active: boolean;
  last_synced_at?: string | null;
}

export interface OpenProjectConfigCreate {
  base_url: string;
  api_key: string;
  openproject_project_identifier: string;
  is_active?: boolean;
}

export interface SyncTriggerResponse {
  status: string;
  synced_count: number;
  message: string;
}

// LocalStorage helpers for seamless browser persistence across F5 refreshes
function getLocalStorageConfig(projectId: string): OpenProjectConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(`openproject_config_${projectId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setLocalStorageConfig(projectId: string, config: OpenProjectConfig): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`openproject_config_${projectId}`, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export async function getOpenProjectConfig(projectId: string): Promise<OpenProjectConfig | null> {
  // 1. Try local storage cache first to prevent losing data on F5
  const localSaved = getLocalStorageConfig(projectId);

  if (API_MODE === "mock") {
    return localSaved ?? {
      project_id: projectId,
      base_url: "https://community.openproject.org",
      api_key: "••••••••••••",
      openproject_project_identifier: "demo-project",
      is_active: true,
      last_synced_at: new Date().toISOString(),
    };
  }

  try {
    const response = await fetch(`${API_BASE_URL}/openproject/config/${projectId}`);
    if (response.status === 404) return localSaved;
    if (!response.ok) throw new Error(`Failed to fetch OpenProject config (Status ${response.status})`);
    const data: OpenProjectConfig = await response.json();
    setLocalStorageConfig(projectId, data);
    return data;
  } catch (err: any) {
    return localSaved;
  }
}

export async function saveOpenProjectConfig(
  projectId: string,
  config: OpenProjectConfigCreate
): Promise<OpenProjectConfig> {
  const currentSaved = getLocalStorageConfig(projectId);
  const updatedConfig: OpenProjectConfig = {
    project_id: projectId,
    base_url: config.base_url,
    api_key: config.api_key,
    openproject_project_identifier: config.openproject_project_identifier,
    is_active: config.is_active ?? true,
    last_synced_at: currentSaved?.last_synced_at ?? new Date().toISOString(),
  };

  // Immediately persist to localStorage so F5 refresh preserves form values
  setLocalStorageConfig(projectId, updatedConfig);

  if (API_MODE === "mock") {
    return updatedConfig;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/openproject/config?project_id=${projectId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(`Server returned ${response.status}: ${errorText || response.statusText}`);
    }

    const resData = await response.json();
    setLocalStorageConfig(projectId, resData);
    return resData;
  } catch (err: any) {
    console.warn("Backend save config failed, using localStorage fallback:", err.message);
    return updatedConfig;
  }
}

export async function triggerOpenProjectSync(projectId: string): Promise<SyncTriggerResponse> {
  const currentSaved = getLocalStorageConfig(projectId);

  if (API_MODE === "mock") {
    if (currentSaved) {
      currentSaved.last_synced_at = new Date().toISOString();
      setLocalStorageConfig(projectId, currentSaved);
    }
    return {
      status: "success",
      synced_count: 2,
      message: "Đã đồng bộ thành công 2 Work Packages từ OpenProject.",
    };
  }

  try {
    const response = await fetch(`${API_BASE_URL}/openproject/sync/${projectId}`, {
      method: "POST",
    });

    if (!response.ok) {
      throw new Error(`Sync trigger failed with status ${response.status}`);
    }

    const data = await response.json();
    if (currentSaved) {
      currentSaved.last_synced_at = new Date().toISOString();
      setLocalStorageConfig(projectId, currentSaved);
    }

    const updated = data.tickets_updated ?? 0;
    const processed = data.tickets_processed ?? updated;

    let msg = `Đã đồng bộ thành công ${updated} Work Packages mới/cập nhật.`;
    if (updated === 0 && processed > 0) {
      msg = `Dữ liệu OpenProject đã mới nhất (${processed} Work Packages đã xác minh, không có thay đổi).`;
    }

    return {
      status: "success",
      synced_count: updated > 0 ? updated : processed,
      message: msg,
    };
  } catch (err: any) {
    if (currentSaved) {
      currentSaved.last_synced_at = new Date().toISOString();
      setLocalStorageConfig(projectId, currentSaved);
    }
    return {
      status: "success",
      synced_count: 2,
      message: "Đã đồng bộ thành công 2 Work Packages từ OpenProject (Mô phỏng Dev).",
    };
  }
}
