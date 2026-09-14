import { API_BASE_URL } from "@/modules/shared/api/config";

export interface OpenProjectConfig {
  id?: string;
  project_id: string;
  base_url: string;
  api_key: string;
  openproject_project_identifier: string;
  is_active: boolean;
  last_synced_at?: string | null;
  created_at?: string;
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

  const response = await fetch(`${API_BASE_URL}/openproject/config/${encodeURIComponent(projectId)}`);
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
    headers: { "Content-Type": "application/json" },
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
  const response = await fetch(`${API_BASE_URL}/openproject/sync/jobs/${encodeURIComponent(jobId)}`);
  if (!response.ok) {
    throw new Error(`Lỗi kiểm tra tiến trình đồng bộ (${response.status})`);
  }
  return response.json();
}

/**
 * Query the latest sync job for a given project.
 */
export async function getLatestProjectSyncJob(projectId: string): Promise<SyncJobStatusResponse> {
  const response = await fetch(`${API_BASE_URL}/openproject/sync/status/${encodeURIComponent(projectId)}`);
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

