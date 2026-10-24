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
import { apiFetch } from "@/modules/shared/api/client";

export async function getAuthConfig(): Promise<AuthConfig> {
  const response = await apiFetch("/auth/config");
  if (!response.ok) {
    throw new Error(`Failed to load auth config: ${response.status}`);
  }
  return response.json();
}

export async function loginWithGoogle(idToken: string, accessToken?: string): Promise<AuthResponse> {
  const response = await apiFetch("/auth/google", {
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
  const response = await apiFetch("/auth/login", {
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

export async function refreshSession(): Promise<AuthResponse> {
  const response = await apiFetch("/auth/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Phiên làm việc đã hết hạn" }));
    throw new Error(err.detail || `Lỗi làm mới phiên: ${response.status}`);
  }
  return response.json();
}

export async function logoutUser(): Promise<{ message: string }> {
  const response = await apiFetch("/auth/logout", {
    method: "POST",
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Đăng xuất thất bại" }));
    throw new Error(err.detail || `Lỗi đăng xuất: ${response.status}`);
  }
  return response.json();
}

export async function fetchCurrentUser(token?: string): Promise<User> {
  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const response = await apiFetch("/auth/me", { headers });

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
  const response = await apiFetch(`/admin/users${query}`);

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể tải danh sách người dùng" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function getAdminUser(userId: string): Promise<AdminUser> {
  const response = await apiFetch(`/admin/users/${userId}`);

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
  const response = await apiFetch(`/admin/users/${userId}/approve`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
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
  const response = await apiFetch(`/admin/users/${userId}/reject`, {
    method: "POST",
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể từ chối người dùng" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function updateUserStatus(userId: string, status: string): Promise<AdminUser> {
  const response = await apiFetch(`/admin/users/${userId}/status`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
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
  const response = await apiFetch(`/admin/users/${userId}/role`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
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
  const response = await apiFetch(`/admin/audit-logs${query}`);

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể tải nhật ký kiểm toán" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function getSystemSettings(): Promise<SystemSettings> {
  const response = await apiFetch("/admin/settings");

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể tải cấu hình hệ thống" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function updateSystemSettings(
  data: SystemSettingsUpdateRequest
): Promise<SystemSettings> {
  const response = await apiFetch("/admin/settings", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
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
  const response = await apiFetch("/admin/security/matrix");

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể tải ma trận phân quyền" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}

export async function updateSecurityMatrix(
  matrix: Record<string, string[]>
): Promise<SecurityMatrixResponse> {
  const response = await apiFetch("/admin/security/matrix", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ matrix }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Không thể cập nhật ma trận phân quyền" }));
    throw new Error(err.detail || `HTTP ${response.status}`);
  }
  return response.json();
}
