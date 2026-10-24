/**
 * Centralized API Client with HttpOnly Cookie credentials and Concurrency-Safe Silent Token Refresh.
 */

import { API_BASE_URL } from "./config";

let isRefreshing = false;
let refreshSubscribers: Array<(success: boolean) => void> = [];

function subscribeTokenRefresh(cb: (success: boolean) => void) {
  refreshSubscribers.push(cb);
}

function onRefreshed(success: boolean) {
  refreshSubscribers.forEach((cb) => cb(success));
  refreshSubscribers = [];
}

/**
 * Handle session expiration: clears local cache and navigates to login with reason.
 */
export function handleSessionExpired() {
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem("tgl_rag_token");
      localStorage.removeItem("tgl_rag_user");
      sessionStorage.removeItem("tgl_rag_token");
      sessionStorage.removeItem("tgl_rag_user");
    } catch {
      // Ignore storage errors
    }

    // Broadcast event for React components
    window.dispatchEvent(new CustomEvent("rag_auth_session_expired"));

    // Only redirect if not already on the login page
    if (!window.location.pathname.startsWith("/login")) {
      const redirectUrl = `/login?reason=session_expired&redirect=${encodeURIComponent(
        window.location.pathname + window.location.search
      )}`;
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = redirectUrl;
    }
  }
}

/**
 * Core API fetch wrapper:
 * 1. Automatically includes credentials: "include" for HttpOnly cookies.
 * 2. Handles 401 responses via silent refresh with a Concurrency Mutex Queue.
 * 3. Retries original requests after refresh, or redirects to login if refresh token expired.
 */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const url =
    input.startsWith("http://") || input.startsWith("https://")
      ? input
      : `${API_BASE_URL}${input.startsWith("/") ? "" : "/"}${input}`;

  const headers = new Headers(init?.headers || {});
  if (!headers.has("X-Requested-With")) {
    headers.set("X-Requested-With", "XMLHttpRequest");
  }

  const options: RequestInit = {
    ...init,
    headers,
    credentials: "include",
  };

  const response = await fetch(url, options);

  if (response.status !== 401) {
    return response;
  }

  // Avoid infinite loops on auth endpoints
  const isAuthEndpoint =
    input.includes("/auth/refresh") ||
    input.includes("/auth/login") ||
    input.includes("/auth/google") ||
    input.includes("/auth/logout");

  if (isAuthEndpoint) {
    return response;
  }

  // 401 on protected endpoint: initiate or await silent refresh
  if (isRefreshing) {
    return new Promise<Response>((resolve, reject) => {
      subscribeTokenRefresh((success) => {
        if (success) {
          fetch(url, options).then(resolve, reject);
        } else {
          reject(new Error("Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại."));
        }
      });
    });
  }

  isRefreshing = true;

  try {
    const refreshUrl = `${API_BASE_URL}/auth/refresh`;
    const refreshRes = await fetch(refreshUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      credentials: "include",
    });

    if (refreshRes.ok) {
      isRefreshing = false;
      onRefreshed(true);
      return await fetch(url, options);
    } else {
      isRefreshing = false;
      onRefreshed(false);
      handleSessionExpired();
      throw new Error("Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.");
    }
  } catch (err) {
    isRefreshing = false;
    onRefreshed(false);
    handleSessionExpired();
    throw err;
  }
}
