export interface User {
  id: string;
  email: string;
  name: string;
  avatar?: string | null;
  role: string;
  department: string;
  domain: string;
  username?: string | null;
  auth_provider?: string;
  system_role?: string;
  approval_status?: "pending" | "approved" | "rejected" | "suspended" | string;
  approved_by?: string | null;
  approved_at?: string | null;
  created_at?: string | null;
  last_login_at?: string | null;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface AuthConfig {
  google_client_id?: string | null;
  allowed_domains: string[];
  app_title?: string;
  app_subtitle?: string;
  logo_url?: string;
  logo_icon_url?: string;
  support_email?: string;
}

export interface SystemSettings {
  app_title: string;
  app_subtitle: string;
  logo_url: string;
  logo_icon_url: string;
  allowed_domains: string[];
  support_email: string;
  updated_at?: string;
  updated_by?: string | null;
}

export interface SystemSettingsUpdateRequest {
  app_title: string;
  app_subtitle: string;
  logo_url: string;
  logo_icon_url: string;
  allowed_domains: string[];
  support_email: string;
}

export interface AdminUser {
  id: string;
  email: string;
  username?: string | null;
  name: string;
  avatar?: string | null;
  auth_provider: string;
  system_role: "Super Admin" | "Admin" | "Member" | "Viewer" | string;
  approval_status: "pending" | "approved" | "rejected" | "suspended" | string;
  approved_by?: string | null;
  approved_at?: string | null;
  department?: string | null;
  domain?: string | null;
  created_at?: string | null;
  last_login_at?: string | null;
  project_count?: number;
  projects?: string[];
}

export interface UserListResponse {
  users: AdminUser[];
  total: number;
  counts: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    suspended: number;
  };
}

export interface AuditLog {
  id: string;
  user_email: string;
  action: string;
  target_type: string;
  target_id?: string | null;
  details: Record<string, any>;
  ip_address?: string | null;
  created_at: string;
}

export interface AuditLogListResponse {
  logs: AuditLog[];
  total: number;
}

export interface SecurityRole {
  id: string;
  code: string;
  name: string;
  scope: "system" | "project" | string;
  is_system_reserved: boolean;
  description?: string | null;
}

export interface SecurityAction {
  code: string;
  category: "project" | "document" | "member" | "rag" | "openproject" | "system" | string;
  name: string;
  description?: string | null;
}

export interface SecurityMatrixResponse {
  roles: SecurityRole[];
  actions: SecurityAction[];
  matrix: Record<string, string[]>;
}

