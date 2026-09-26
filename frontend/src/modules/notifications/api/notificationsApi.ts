import { API_BASE_URL } from "@/modules/shared/api/config";

export interface NotificationItem {
  id: string;
  user_email?: string | null;
  project_id?: string | null;
  title: string;
  message: string;
  type: "info" | "success" | "warning" | "error";
  link?: string | null;
  is_read: boolean;
  created_at: string;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  unread_count: number;
}

function getAuthHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("tgl_rag_token");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }
  return headers;
}

export async function fetchNotifications(limit = 20): Promise<NotificationListResponse> {
  const res = await fetch(`${API_BASE_URL}/notifications?limit=${limit}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch notifications: ${res.status}`);
  }
  return res.json();
}

export async function markNotificationRead(id: string): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/notifications/${id}/read`, {
    method: "PATCH",
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    throw new Error(`Failed to mark notification as read: ${res.status}`);
  }
}

export async function markAllNotificationsRead(): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/notifications/read-all`, {
    method: "POST",
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    throw new Error(`Failed to mark all notifications as read: ${res.status}`);
  }
}
