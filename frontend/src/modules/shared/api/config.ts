/**
 * Consolidated API Base URL & Mock Mode configuration.
 * - Defaults to "/api" in browser environment so all requests are cleanly routed via Nginx /api/ gateway.
 * - Respects NEXT_PUBLIC_API_BASE_URL if explicitly provided in environment.
 * - Supports NEXT_PUBLIC_API_MODE=mock for standalone UI development & E2E testing without a live backend.
 */
export const API_MODE = process.env.NEXT_PUBLIC_API_MODE === "mock" ? "mock" : "live";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL !== undefined && process.env.NEXT_PUBLIC_API_BASE_URL !== ""
    ? process.env.NEXT_PUBLIC_API_BASE_URL
    : typeof window !== "undefined"
    ? "/api"
    : process.env.BACKEND_URL || "http://localhost:8000";
