import { apiFetch } from "@/modules/shared/api/client";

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

export async function fetchNotifications(limit = 20): Promise<NotificationListResponse> {
  const res = await apiFetch(`/notifications?limit=${limit}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch notifications: ${res.status}`);
  }
  return res.json();
}

export async function markNotificationRead(id: string): Promise<void> {
  const res = await apiFetch(`/notifications/${id}/read`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Failed to mark notification as read: ${res.status}`);
  }
}

export async function markAllNotificationsRead(): Promise<void> {
  const res = await apiFetch("/notifications/read-all", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Failed to mark all notifications as read: ${res.status}`);
  }
}
