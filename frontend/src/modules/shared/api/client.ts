/**
 * Centralized API Client with HttpOnly Cookie credentials, Mock Mode support,
 * and Concurrency-Safe Silent Token Refresh.
 */

import i18n from "@/modules/shared/i18n/i18n";
import { API_BASE_URL, API_MODE } from "./config";
import { handleMockApiFetch } from "./mockHandler";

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
      localStorage.removeItem("ragapp_active_project_id");
      localStorage.removeItem("rag_active_user_id");
      sessionStorage.removeItem("tgl_rag_token");
      sessionStorage.removeItem("tgl_rag_user");
    } catch {
      // Ignore storage errors
    }

    window.dispatchEvent(new CustomEvent("rag_auth_session_expired"));

    if (!window.location.pathname.startsWith("/login")) {
      const redirectUrl = `/login?reason=session_expired&redirect=${encodeURIComponent(
        window.location.pathname + window.location.search
      )}`;
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = redirectUrl;
    }
  }
}

export interface ApiFetchOptions extends RequestInit {
  skipAuthRedirect?: boolean;
}

export async function apiFetch(input: string, init?: ApiFetchOptions): Promise<Response> {
  const { skipAuthRedirect = false, ...fetchInit } = init || {};
  if (API_MODE === "mock") {
    return handleMockApiFetch(input, fetchInit);
  }

  const url =
    input.startsWith("http://") || input.startsWith("https://")
      ? input
      : `${API_BASE_URL}${input.startsWith("/") ? "" : "/"}${input}`;

  const headers = new Headers(fetchInit.headers || {});
  if (!headers.has("X-Requested-With")) {
    headers.set("X-Requested-With", "XMLHttpRequest");
  }

  const options: RequestInit = {
    ...fetchInit,
    headers,
    credentials: "include",
  };

  const response = await fetch(url, options);

  if (response.status !== 401 || skipAuthRedirect) {
    return response;
  }

  const isAuthEndpoint =
    input.includes("/auth/refresh") ||
    input.includes("/auth/login") ||
    input.includes("/auth/google") ||
    input.includes("/auth/logout");

  if (isAuthEndpoint) {
    return response;
  }

  const expiredMessage = i18n.t(
    "auth.session_expired_error",
    "Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại."
  );

  if (isRefreshing) {
    return new Promise<Response>((resolve, reject) => {
      subscribeTokenRefresh((success) => {
        if (success) {
          fetch(url, options).then(resolve, reject);
        } else {
          reject(new Error(expiredMessage));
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
      throw new Error(expiredMessage);
    }
  } catch (err) {
    isRefreshing = false;
    onRefreshed(false);
    handleSessionExpired();
    throw err;
  }
}
