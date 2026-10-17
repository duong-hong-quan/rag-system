import { API_BASE_URL } from "@/modules/shared/api/config";

function getAuthHeaders(includeContentType = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeContentType) {
    headers["Content-Type"] = "application/json";
  }
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("tgl_rag_token");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }
  return headers;
}

export interface OpenProjectConfig {
  id?: string;
  project_id: string;
  base_url: string;
  api_key: string;
  openproject_project_identifier: string;
  is_active: boolean;
  wireguard_conf?: string | null;
  last_synced_at?: string | null;
  created_at?: string;
}

export interface OpenProjectConfigCreate {
  base_url?: string;
  api_key: string;
  openproject_project_identifier?: string;
  is_active?: boolean;
  wireguard_conf?: string | null;
}

export interface OpenProjectServiceStatusResponse {
  is_configured: boolean;
  service_url?: string | null;
  is_healthy: boolean;
  service_name?: string | null;
  mode: string;
  message: string;
}

export interface WireGuardConfigResponse {
  status: string;
  message: string;
  has_config: boolean;
  preview?: string | null;
  updated_at?: string | null;
}

export interface SyncTriggerResponse {
  status: string;
  synced_count: number;
  message: string;
}

export interface SyncJobResponse {
  job_id: string;
  project_id: string;
  status: string;
  progress: number;
  message: string;
}

export interface SyncJobStatusResponse {
  job_id: string;
  project_id: string;
  status: string;
  progress: number;
  message: string;
  tickets_processed: number;
  tickets_updated: number;
  total_tickets: number;
  error?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
}

/**
 * Fetch OpenProject connection settings directly from PostgreSQL database.
 * Returns null if no configuration has been created yet for this project.
 */
export async function getOpenProjectConfig(projectId: string): Promise<OpenProjectConfig | null> {
  if (!projectId) return null;

  const response = await fetch(`${API_BASE_URL}/openproject/config/${encodeURIComponent(projectId)}`, {
    headers: getAuthHeaders(),
  });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(`Lỗi tải cấu hình OpenProject từ cơ sở dữ liệu (${response.status}): ${errorText || response.statusText}`);
  }
  return response.json();
}

/**
 * Save or update OpenProject connection settings into PostgreSQL database.
 */
export async function saveOpenProjectConfig(
  projectId: string,
  config: OpenProjectConfigCreate
): Promise<OpenProjectConfig> {
  if (!projectId) {
    throw new Error("Mã dự án (project_id) không được để trống");
  }

  const response = await fetch(`${API_BASE_URL}/openproject/config?project_id=${encodeURIComponent(projectId)}`, {
    method: "POST",
    headers: getAuthHeaders(true),
    body: JSON.stringify(config),
  });

  if (!response.ok) {
    const errJson = await response.json().catch(() => null);
    const detail = errJson?.detail || (await response.text().catch(() => ""));
    throw new Error(`Không thể lưu cấu hình OpenProject vào database: ${detail || response.statusText}`);
  }

  return response.json();
}

/**
 * Trigger manual background sync for OpenProject tickets against database configuration.
 * Returns immediately with 202 Accepted and the created job identifier.
 */
export async function triggerOpenProjectSyncJob(projectId: string): Promise<SyncJobResponse> {
  if (!projectId) {
    throw new Error("Mã dự án (project_id) không được để trống");
  }

  const response = await fetch(`${API_BASE_URL}/openproject/sync/${encodeURIComponent(projectId)}`, {
    method: "POST",
    headers: getAuthHeaders(),
  });

  if (!response.ok) {
    const errJson = await response.json().catch(() => null);
    const detail = errJson?.detail || (await response.text().catch(() => ""));
    throw new Error(`Khởi tạo tiến trình đồng bộ thất bại (${response.status}): ${detail || response.statusText}`);
  }

  return response.json();
}

/**
 * Check the progress and status of a specific background sync job.
 */
export async function getOpenProjectJobStatus(jobId: string): Promise<SyncJobStatusResponse> {
  const response = await fetch(`${API_BASE_URL}/openproject/sync/jobs/${encodeURIComponent(jobId)}`, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    throw new Error(`Lỗi kiểm tra tiến trình đồng bộ (${response.status})`);
  }
  return response.json();
}

/**
 * Query the latest sync job for a given project.
 */
export async function getLatestProjectSyncJob(projectId: string): Promise<SyncJobStatusResponse> {
  const response = await fetch(`${API_BASE_URL}/openproject/sync/status/${encodeURIComponent(projectId)}`, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    throw new Error(`Lỗi kiểm tra trạng thái đồng bộ (${response.status})`);
  }
  return response.json();
}

/**
 * Alias for triggerOpenProjectSyncJob to support existing callers.
 */
export async function triggerOpenProjectSync(projectId: string): Promise<SyncTriggerResponse> {
  const job = await triggerOpenProjectSyncJob(projectId);
  return {
    status: job.status,
    synced_count: 0,
    message: job.message,
  };
}

/**
 * Upload a WireGuard .conf file for private network OpenProject synchronization.
 */
export async function uploadWireGuardConfigFile(
  projectId: string,
  file: File
): Promise<WireGuardConfigResponse> {
  if (!projectId) {
    throw new Error("Mã dự án (project_id) không được để trống");
  }

  const formData = new FormData();
  formData.append("project_id", projectId);
  formData.append("file", file);

  const response = await fetch(`${API_BASE_URL}/openproject/vpn-config`, {
    method: "POST",
    headers: getAuthHeaders(false),
    body: formData,
  });

  if (!response.ok) {
    const errJson = await response.json().catch(() => null);
    const detail = errJson?.detail || (await response.text().catch(() => ""));
    throw new Error(`Tải lên file WireGuard thất bại (${response.status}): ${detail || response.statusText}`);
  }

  return response.json();
}

/**
 * Check whether WireGuard VPN configuration exists for a project.
 */
export async function getWireGuardConfigStatus(projectId: string): Promise<WireGuardConfigResponse> {
  const response = await fetch(`${API_BASE_URL}/openproject/vpn-config/${encodeURIComponent(projectId)}`, {
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    throw new Error(`Lỗi kiểm tra cấu hình WireGuard (${response.status})`);
  }
  return response.json();
}

/**
 * Remove WireGuard VPN configuration for a project.
 */
export async function deleteWireGuardConfigFile(projectId: string): Promise<WireGuardConfigResponse> {
  const response = await fetch(`${API_BASE_URL}/openproject/vpn-config/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    throw new Error(`Xóa cấu hình WireGuard thất bại (${response.status})`);
  }
  return response.json();
}

export interface OpenProjectTestConnectionResponse {
  success: boolean;
  message: string;
  status_code?: number | null;
}

/**
 * Test connection and authentication to OpenProject.
 */
export async function testOpenProjectConnection(params: {
  base_url?: string;
  api_key: string;
  openproject_project_identifier?: string;
}): Promise<OpenProjectTestConnectionResponse> {
  const response = await fetch(`${API_BASE_URL}/openproject/test-connection`, {
    method: "POST",
    headers: getAuthHeaders(true),
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    const errJson = await response.json().catch(() => null);
    const detail = errJson?.detail || (await response.text().catch(() => ""));
    throw new Error(detail || `Lỗi kiểm tra kết nối (${response.status})`);
  }

  return response.json();
}

/**
 * Fetch health & configuration status of the OpenProject Whitelisted IP worker microservice.
 */
export async function getOpenProjectServiceStatus(): Promise<OpenProjectServiceStatusResponse> {
  try {
    const response = await fetch(`${API_BASE_URL}/openproject/service-status`);
    if (!response.ok) {
      return {
        is_configured: false,
        is_healthy: false,
        mode: "whitelisted_ip_service",
        message: `Máy chủ dịch vụ phản hồi HTTP ${response.status}`,
      };
    }
    return response.json();
  } catch (err: any) {
    return {
      is_configured: false,
      is_healthy: false,
      mode: "whitelisted_ip_service",
      message: err.message || "Không thể kết nối đến máy chủ kiểm tra trạng thái",
    };
  }
}



