import type {
  AdminUser,
  AuthConfig,
  AuthResponse,
  AuditLogListResponse,
  SecurityMatrixResponse,
  SystemSettings,
  SystemSettingsUpdateRequest,
  User,
  UserListResponse,
} from "../types";
import { API_BASE_URL } from "@/modules/shared/api/config";

function getAuthHeader(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const token = localStorage.getItem("tgl_rag_token");
    if (token) {
      return { Authorization: `Bearer ${token}` };
    }
    const raw = localStorage.getItem("rag_auth");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token) {
        return { Authorization: `Bearer ${parsed.token}` };
      }
    }
  } catch {
    // Ignore storage parse errors
  }
  return {};
}

export async function getAuthConfig(): Promise<AuthConfig> {
  const response = await fetch(`${API_BASE_URL}/auth/config`);
  if (!response.ok) {
    throw new Error(`Failed to load auth config: ${response.status}`);
  }
  return response.json();
}

export async function loginWithGoogle(idToken: string, accessToken?: string): Promise<AuthResponse> {
  const response = await fetch(`${API_BASE_URL}/auth/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id_token: idToken, access_token: accessToken }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Đăng nhập Google thất bại" }));
    throw new Error(err.detail || `Lỗi đăng nhập: ${response.status}`);
  }
  return response.json();
}

export async function loginLocal(credentials: { username: string; password: string }): Promise<AuthResponse> {
  const response = await fetch(`${API_BASE_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Đăng nhập thất bại" }));
    throw new Error(err.detail || `Lỗi đăng nhập: ${response.status}`);
  }
  return response.json();
}

export async function fetchCurrentUser(token: string): Promise<User> {
  const response = await fetch(`${API_BASE_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch current user: ${response.status}`);
  }
  return response.json();
}

// ==============================
// SUPER ADMIN MANAGEMENT APIS
// ==============================

export async function listAdminUsers(params?: {
  status?: string;
  role?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<UserListResponse> {
  const searchParams = new URLSearchParams();
  if (params?.status && params.status !== "all") searchParams.set("status", params.status);
  if (params?.role && params.role !== "all") searchParams.set("role", params.role);
  if (params?.search && params.search.trim()) searchParams.set("search", params.search.trim());
  if (params?.limit) searchParams.set("limit", params.limit.toString());
  if (params?.offset) searchParams.set("offset", params.offset.toString());

  const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
  const response = await fetch(`${API_BASE_URL}/admin/users${query}`, {
    headers: {
      ...getAuthHeader(),
    },
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể tải danh sách người dùng" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function getAdminUser(userId: string): Promise<AdminUser> {
  const response = await fetch(`${API_BASE_URL}/admin/users/${userId}`, {
    headers: {
      ...getAuthHeader(),
    },
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể lấy thông tin người dùng" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function approveUser(
  userId: string,
  data?: { system_role?: string; department?: string }
): Promise<AdminUser> {
  const response = await fetch(`${API_BASE_URL}/admin/users/${userId}/approve`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeader(),
    },
    body: JSON.stringify(data || {}),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể phê duyệt người dùng" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function rejectUser(userId: string): Promise<AdminUser> {
  const response = await fetch(`${API_BASE_URL}/admin/users/${userId}/reject`, {
    method: "POST",
    headers: {
      ...getAuthHeader(),
    },
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể từ chối người dùng" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function updateUserStatus(userId: string, status: string): Promise<AdminUser> {
  const response = await fetch(`${API_BASE_URL}/admin/users/${userId}/status`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeader(),
    },
    body: JSON.stringify({ status }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể cập nhật trạng thái người dùng" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function updateUserRole(userId: string, system_role: string): Promise<AdminUser> {
  const response = await fetch(`${API_BASE_URL}/admin/users/${userId}/role`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeader(),
    },
    body: JSON.stringify({ system_role }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể cập nhật vai trò người dùng" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function listAuditLogs(params?: {
  limit?: number;
  action?: string;
}): Promise<AuditLogListResponse> {
  const searchParams = new URLSearchParams();
  if (params?.limit) searchParams.set("limit", params.limit.toString());
  if (params?.action && params.action !== "all") searchParams.set("action", params.action);

  const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
  const response = await fetch(`${API_BASE_URL}/admin/audit-logs${query}`, {
    headers: {
      ...getAuthHeader(),
    },
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể tải nhật ký kiểm toán" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function getSystemSettings(): Promise<SystemSettings> {
  const response = await fetch(`${API_BASE_URL}/admin/settings`, {
    headers: {
      ...getAuthHeader(),
    },
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể tải cấu hình hệ thống" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function updateSystemSettings(
  data: SystemSettingsUpdateRequest
): Promise<SystemSettings> {
  const response = await fetch(`${API_BASE_URL}/admin/settings`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeader(),
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể cập nhật cấu hình hệ thống" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function getSecurityMatrix(): Promise<SecurityMatrixResponse> {
  const response = await fetch(`${API_BASE_URL}/admin/security/matrix`, {
    headers: {
      ...getAuthHeader(),
    },
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể tải ma trận phân quyền" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function updateSecurityMatrix(
  matrix: Record<string, string[]>
): Promise<SecurityMatrixResponse> {
  const response = await fetch(`${API_BASE_URL}/admin/security/matrix`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeader(),
    },
    body: JSON.stringify({ matrix }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể cập nhật ma trận phân quyền" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}


