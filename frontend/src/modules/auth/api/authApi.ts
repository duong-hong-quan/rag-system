import type { AuthConfig, AuthResponse, User } from "../types";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL !== undefined && process.env.NEXT_PUBLIC_API_BASE_URL !== ""
    ? process.env.NEXT_PUBLIC_API_BASE_URL
    : typeof window !== "undefined" && (window.location.port === "3000" || window.location.port === "3002") && !window.location.hostname.includes("backend")
    ? ""
    : "http://localhost:8000";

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

export async function fetchCurrentUser(token: string): Promise<User> {
  const response = await fetch(`${API_BASE_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch current user: ${response.status}`);
  }
  return response.json();
}
