/**
 * Consolidated API Base URL configuration.
 * - Defaults to "/api" in browser environment so all requests are cleanly routed via Nginx /api/ gateway.
 * - Respects NEXT_PUBLIC_API_BASE_URL if explicitly provided in environment.
 * - Fallbacks to local FastAPI address when running in SSR / standalone mode.
 */
export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL !== undefined && process.env.NEXT_PUBLIC_API_BASE_URL !== ""
    ? process.env.NEXT_PUBLIC_API_BASE_URL
    : typeof window !== "undefined"
    ? "/api"
    : process.env.BACKEND_URL || "http://localhost:8000";
