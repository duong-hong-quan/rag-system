"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Badge, Popover, Spin } from "antd";
import { useTranslation } from "react-i18next";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/modules/notifications/api/notificationsApi";

function formatRelativeTime(dateString: string): string {
  try {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHours = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffSec < 60) return "Vừa xong";
    if (diffMin < 60) return `${diffMin} phút trước`;
    if (diffHours < 24) return `${diffHours} giờ trước`;
    if (diffDays === 1) return "Hôm qua";
    if (diffDays < 7) return `${diffDays} ngày trước`;
    return date.toLocaleDateString("vi-VN", { month: "numeric", day: "numeric" });
  } catch {
    return dateString;
  }
}

function getTypeIcon(type: string): { icon: string; color: string; bg: string } {
  switch (type) {
    case "success":
      return { icon: "check_circle", color: "text-emerald-500", bg: "bg-emerald-50 dark:bg-emerald-950/30" };
    case "warning":
      return { icon: "warning", color: "text-amber-500", bg: "bg-amber-50 dark:bg-amber-950/30" };
    case "error":
      return { icon: "error", color: "text-rose-500", bg: "bg-rose-50 dark:bg-rose-950/30" };
    default:
      return { icon: "info", color: "text-sky-500", bg: "bg-sky-50 dark:bg-sky-950/30" };
  }
}

export function NotificationPopover() {
  const { t } = useTranslation();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifications = useCallback(async () => {
    try {
      const data = await fetchNotifications(30);
      setNotifications(data.items || []);
      setUnreadCount(data.unread_count || 0);
    } catch {
      // Background fetch failure should remain non-blocking
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadNotifications();
    }, 0);
    const interval = setInterval(loadNotifications, 25000);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [loadNotifications]);

  const handleNotificationClick = async (notif: NotificationItem) => {
    if (!notif.is_read) {
      try {
        await markNotificationRead(notif.id);
        setNotifications((prev) =>
          prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      } catch {
        // Non-blocking
      }
    }
    setOpen(false);
    if (notif.link) {
      router.push(notif.link);
    }
  };

  const handleMarkAllRead = async () => {
    setLoading(true);
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      // Non-blocking
    } finally {
      setLoading(false);
    }
  };

  const content = (
    <div className="w-[340px] sm:w-[380px] max-h-[480px] flex flex-col text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900">
      {/* Popover Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-xs sm:text-sm">
            {t("notifications.title", "Thông báo")}
          </span>
          {unreadCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-primary text-white">
              {unreadCount}
            </span>
          )}
        </div>
        {unreadCount > 0 && (
          <button
            onClick={handleMarkAllRead}
            disabled={loading}
            className="text-[11px] text-primary hover:underline font-medium transition-colors cursor-pointer"
          >
            {t("notifications.mark_all_read", "Đã đọc tất cả")}
          </button>
        )}
      </div>

      {/* Notifications List */}
      <div className="overflow-y-auto max-h-[380px] divide-y divide-slate-100 dark:divide-slate-800/60">
        {notifications.length > 0 ? (
          notifications.map((notif) => {
            const { icon, color, bg } = getTypeIcon(notif.type);
            return (
              <div
                key={notif.id}
                onClick={() => handleNotificationClick(notif)}
                className={`flex items-start gap-3 p-3 transition-colors cursor-pointer ${
                  notif.is_read
                    ? "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    : "bg-primary/5 hover:bg-primary/10"
                }`}
              >
                <div className={`p-2 rounded-lg ${bg} shrink-0 mt-0.5`}>
                  <span className={`material-symbols-outlined text-[18px] ${color}`}>
                    {icon}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-xs font-semibold truncate ${
                        notif.is_read ? "text-slate-800 dark:text-slate-200" : "text-slate-900 dark:text-slate-100 font-bold"
                      }`}
                    >
                      {notif.title}
                    </span>
                    {!notif.is_read && (
                      <span className="h-2 w-2 rounded-full bg-primary shrink-0"></span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5 font-normal leading-relaxed">
                    {notif.message}
                  </p>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 block">
                    {formatRelativeTime(notif.created_at)}
                  </span>
                </div>
              </div>
            );
          })
        ) : (
          <div className="py-8 text-center text-slate-500 dark:text-slate-400 flex flex-col items-center">
            <span className="material-symbols-outlined text-slate-400 text-[32px] mb-1">
              notifications_none
            </span>
            <span className="text-xs">
              {t("notifications.empty", "Không có thông báo mới")}
            </span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <Popover
      content={content}
      trigger="click"
      open={open}
      onOpenChange={setOpen}
      placement="bottomRight"
      overlayClassName="notifications-popover"
      overlayInnerStyle={{ padding: 0, borderRadius: 12, overflow: "hidden" }}
    >
      <button
        className="relative p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors cursor-pointer"
        title={t("topbar.notifications_tooltip", "Thông báo hệ thống")}
      >
        <span className="material-symbols-outlined text-[20px]">notifications</span>
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
          </span>
        )}
      </button>
    </Popover>
  );
}
